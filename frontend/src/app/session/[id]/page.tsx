"use client";

import { useParams } from "next/navigation";
import SessionDriver from "@/features/session/SessionDriver";

export default function SessionPage() {
  const params = useParams<{ id: string }>();
  return <SessionDriver sessionId={params.id} />;
}
