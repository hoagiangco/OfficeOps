-- Migration: 20261120135000_add_ticket_performance_indexes

-- Ticket composite and sorting indexes
CREATE INDEX IF NOT EXISTS "Ticket_createdAt_idx" ON "Ticket"("createdAt" DESC);
CREATE INDEX IF NOT EXISTS "Ticket_status_createdAt_idx" ON "Ticket"("status", "createdAt" DESC);
CREATE INDEX IF NOT EXISTS "Ticket_priority_createdAt_idx" ON "Ticket"("priority", "createdAt" DESC);
CREATE INDEX IF NOT EXISTS "Ticket_type_createdAt_idx" ON "Ticket"("type", "createdAt" DESC);
CREATE INDEX IF NOT EXISTS "Ticket_assigneeId_status_createdAt_idx" ON "Ticket"("assigneeId", "status", "createdAt" DESC);
CREATE INDEX IF NOT EXISTS "Ticket_customerId_createdAt_idx" ON "Ticket"("customerId", "createdAt" DESC);

-- Foreign-key and lookup indexes for related ticket tables
CREATE INDEX IF NOT EXISTS "TicketAttachment_ticketId_idx" ON "TicketAttachment"("ticketId");
CREATE INDEX IF NOT EXISTS "TicketLog_ticketId_createdAt_idx" ON "TicketLog"("ticketId", "createdAt" DESC);
CREATE INDEX IF NOT EXISTS "StockIssue_ticketId_idx" ON "StockIssue"("ticketId");
CREATE INDEX IF NOT EXISTS "StockIssue_status_idx" ON "StockIssue"("status");
CREATE INDEX IF NOT EXISTS "PartReplacement_ticketId_idx" ON "PartReplacement"("ticketId");
CREATE INDEX IF NOT EXISTS "PartReplacement_equipmentId_idx" ON "PartReplacement"("equipmentId");
