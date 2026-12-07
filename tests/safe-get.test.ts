import { createServer, connect, type AddressInfo } from "node:net";
import { describe, expect, it } from "vitest";
import { pinnedLookup } from "../src/network/safe-get";

describe("pinned DNS lookup", () => {
  it("answers both the single-address and the all-addresses form", () => {
    const lookup = pinnedLookup({ address: "203.0.114.7", family: 4 });
    const single: unknown[] = [];
    lookup("example.test", { family: 0 }, (...args) => single.push(...args));
    expect(single).toEqual([null, "203.0.114.7", 4]);
    const all: unknown[] = [];
    lookup("example.test", { all: true }, (...args) => all.push(...args));
    expect(all).toEqual([null, [{ address: "203.0.114.7", family: 4 }]]);
  });

  it("connects when Node asks for every address (autoSelectFamily)", async () => {
    const server = createServer((socket) => socket.end("ok"));
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address() as AddressInfo;
    try {
      const reply = await new Promise<string>((resolve, reject) => {
        const socket = connect({
          host: "pinned.example.test",
          port,
          autoSelectFamily: true,
          lookup: pinnedLookup({ address: "127.0.0.1", family: 4 }) as never
        });
        let text = "";
        socket.on("data", (chunk) => { text += String(chunk); });
        socket.on("end", () => resolve(text));
        socket.on("error", reject);
      });
      expect(reply).toBe("ok");
    } finally {
      server.close();
    }
  });
});
