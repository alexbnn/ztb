import { useEffect, useRef, useState } from "react";
import { deployWsUrl } from "@/lib/api";

export type LogLine = { ts: number; type: "start" | "line" | "end" | "error" | "result"; data?: unknown };

export function useDeployStream() {
  const [lines, setLines] = useState<LogLine[]>([]);
  const [running, setRunning] = useState(false);
  const [connected, setConnected] = useState(false);
  const [lastResult, setLastResult] = useState<unknown>(null);
  const wsRef = useRef<WebSocket | null>(null);

  useEffect(() => {
    const ws = new WebSocket(deployWsUrl());
    wsRef.current = ws;

    ws.onopen = () => setConnected(true);
    ws.onclose = () => {
      setConnected(false);
      setRunning(false);
    };
    ws.onerror = () => {
      setConnected(false);
      setRunning(false);
    };
    ws.onmessage = (e) => {
      try {
        const msg = JSON.parse(e.data);
        setLines((prev) => [...prev, { ts: Date.now(), ...msg }]);
        if (msg.type === "start") setRunning(true);
        if (msg.type === "end" || msg.type === "error") setRunning(false);
        if (msg.type === "result") setLastResult(msg.data);
      } catch {
        // ignore
      }
    };

    return () => ws.close();
  }, []);

  function send(payload: Record<string, unknown>) {
    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
    setLines([]);
    setLastResult(null);
    wsRef.current.send(JSON.stringify(payload));
  }

  function clear() {
    setLines([]);
    setLastResult(null);
  }

  return { lines, running, connected, send, clear, lastResult };
}
