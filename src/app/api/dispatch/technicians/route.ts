import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/auth";
import { withErrors, HttpError } from "@/lib/http";

export const GET = withErrors(async (req: Request) => {
  const session = await getSession();
  if (!session) throw new HttpError(401, "Chưa đăng nhập");

  const minimal = new URL(req.url).searchParams.get("minimal") === "1";

  if (minimal) {
    const [technicians, openGroups] = await Promise.all([
      prisma.user.findMany({
        where: {
          isActive: true,
          role: { in: ["FIELD_TECH", "DISPATCHER"] },
        },
        select: {
          id: true,
          name: true,
          phone: true,
          role: true,
          region: true,
          skills: true,
        },
        orderBy: [{ role: "desc" }, { name: "asc" }],
      }),
      prisma.ticket.groupBy({
        by: ["assigneeId"],
        where: {
          assigneeId: { not: null },
          status: { in: ["ASSIGNED", "IN_PROGRESS", "WAITING_PARTS", "WAITING_CUSTOMER"] },
        },
        _count: { _all: true },
      }),
    ]);

    const openCountByTechId = new Map<string, number>();
    for (const g of openGroups) {
      if (g.assigneeId) openCountByTechId.set(g.assigneeId, g._count._all);
    }

    return NextResponse.json(
      technicians.map((t) => ({
        ...t,
        openTicketsCount: openCountByTechId.get(t.id) || 0,
      }))
    );
  }

  const technicians = await prisma.user.findMany({
    where: {
      isActive: true,
      role: { in: ["FIELD_TECH", "DISPATCHER"] },
    },
    select: {
      id: true,
      name: true,
      email: true,
      phone: true,
      role: true,
      region: true,
      skills: true,
      assignedTickets: {
        where: {
          status: { in: ["ASSIGNED", "IN_PROGRESS", "WAITING_PARTS", "WAITING_CUSTOMER"] },
        },
        select: {
          id: true,
          code: true,
          status: true,
          priority: true,
          customer: { select: { name: true } },
          equipment: { select: { model: true, serialNumber: true } },
        },
        orderBy: { createdAt: "desc" },
      },
    },
    orderBy: [{ role: "desc" }, { name: "asc" }],
  });

  const techIds = technicians.map((t) => t.id);
  const latestCheckIns =
    techIds.length > 0
      ? await prisma.ticket.findMany({
          where: {
            assigneeId: { in: techIds },
            checkInLat: { not: null },
            checkInLng: { not: null },
            checkInAt: { not: null },
          },
          distinct: ["assigneeId"],
          orderBy: [{ assigneeId: "asc" }, { checkInAt: "desc" }],
          select: {
            assigneeId: true,
            checkInLat: true,
            checkInLng: true,
            checkInAt: true,
            code: true,
            customer: { select: { name: true, address: true } },
          },
        })
      : [];

  const latestByTechId = new Map<string, (typeof latestCheckIns)[number]>();
  for (const row of latestCheckIns) {
    if (row.assigneeId && !latestByTechId.has(row.assigneeId)) {
      latestByTechId.set(row.assigneeId, row);
    }
  }

  const result = technicians.map((t) => {
    const latestCheckInTicket = latestByTechId.get(t.id);
    return {
      ...t,
      openTicketsCount: t.assignedTickets.length,
      lastLocation: latestCheckInTicket
        ? {
            latitude: latestCheckInTicket.checkInLat,
            longitude: latestCheckInTicket.checkInLng,
            checkInAt: latestCheckInTicket.checkInAt,
            ticketCode: latestCheckInTicket.code,
            customerName: latestCheckInTicket.customer?.name || "",
            customerAddress: latestCheckInTicket.customer?.address || "",
          }
        : null,
    };
  });

  return NextResponse.json(result);
});
