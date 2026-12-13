"use client";

import { useRouter } from "next/navigation";
import { performClientLogout } from "@/lib/clientAuth";

export default function LogoutButton() {
  const router = useRouter();
  return (
    <button
      className="rounded bg-gray-800 px-3 py-1 text-white"
      onClick={async () => {
        await performClientLogout();
        router.replace("/login");
        router.refresh();
      }}
    >
      Đăng xuất
    </button>
  );
}
