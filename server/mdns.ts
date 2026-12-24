import { createSocket } from "node:dgram";

/**
 * Tells the home network where a .local name is, as printers and small devices
 * do, so nobody has to edit a hosts file or reserve an address (RFC 6762).
 * It answers for one name and knows nothing else.
 */
const group = "224.0.0.251";
const mdnsPort = 5353;
const seconds = 120;
const [A, NSEC, ANY, IN, CACHE_FLUSH] = [1, 47, 255, 1, 0x8000];

const encode = (name: string) =>
  Buffer.concat([
    ...name
      .split(".")
      .map((part) =>
        Buffer.concat([Buffer.from([part.length]), Buffer.from(part)]),
      ),
    Buffer.from([0]),
  ]);
/** Follows compression pointers, which only ever lead backwards. */
function readName(data: Buffer, start: number) {
  const parts: string[] = [];
  let at = start;
  let end = 0;
  let limit = start;
  for (;;) {
    const length = data.readUInt8(at);
    if (length >= 0xc0) {
      const to = data.readUInt16BE(at) & 0x3fff;
      if (to >= limit) throw Error("pointer");
      end ||= at + 2;
      at = limit = to;
    } else if (length > 63) throw Error("label");
    else if (!length) return { name: parts.join("."), next: end || at + 1 };
    else {
      if (at + 1 + length > data.length || parts.length > 20)
        throw Error("name");
      parts.push(data.toString("latin1", at + 1, at + 1 + length));
      at += 1 + length;
    }
  }
}
function record(name: string, type: number, ttl: number, data: Buffer) {
  const head = Buffer.alloc(10);
  head.writeUInt16BE(type, 0);
  head.writeUInt16BE(IN | CACHE_FLUSH, 2);
  head.writeUInt32BE(ttl, 4);
  head.writeUInt16BE(data.length, 8);
  return Buffer.concat([encode(name), head, data]);
}
/** "Here it is, and it has no IPv6 address", which saves others a wait. */
export function announcement(name: string, address: string, ttl = seconds) {
  const head = Buffer.alloc(12);
  head.writeUInt16BE(0x8400, 2);
  head.writeUInt16BE(1, 6);
  head.writeUInt16BE(1, 10);
  const only = Buffer.concat([encode(name), Buffer.from([0, 1, 0x40])]);
  return Buffer.concat([
    head,
    record(name, A, ttl, Buffer.from(address.split(".").map(Number))),
    record(name, NSEC, ttl, only),
  ]);
}
/** Whether a packet asks for this name. Anything odd is not a question. */
export function asks(data: Buffer, name: string) {
  try {
    // A reply, or some other kind of request.
    if (data.readUInt16BE(2) & 0xf800) return false;
    let at = 12;
    for (let left = Math.min(data.readUInt16BE(4), 50); left > 0; left--) {
      const found = readName(data, at);
      const type = data.readUInt16BE(found.next);
      at = found.next + 4;
      if (
        found.name.toLowerCase() === name.toLowerCase() &&
        // For IPv6 the answer is that there is none.
        [A, 28, ANY].includes(type)
      )
        return true;
    }
  } catch {
    // Cut short or made up.
  }
  return false;
}
/** Announces the name until closed. Without the port it stays quiet. */
export function announce(name: string, address: string, port = mdnsPort) {
  const socket = createSocket({ type: "udp4", reuseAddr: true });
  let up = false;
  const say = (ttl?: number) => {
    if (up) socket.send(announcement(name, address, ttl), port, group);
  };
  socket.on("error", () => {
    if (up) socket.close();
    up = false;
  });
  socket.on("message", (data, from) => {
    if (!asks(data, name)) return;
    if (from.port === mdnsPort) return say();
    // A simple resolver wants its own number and question back.
    const reply = announcement(name, address, 10);
    const { next } = readName(data, 12);
    data.copy(reply, 0, 0, 2);
    reply.writeUInt16BE(1, 4);
    socket.send(
      Buffer.concat([
        ...[reply.subarray(0, 12), data.subarray(12, next + 4)],
        reply.subarray(12),
      ]),
      ...([from.port, from.address] as const),
    );
  });
  const ready = new Promise<boolean>((done) => {
    socket.once("error", () => done(false));
    // Only Windows delivers group messages to one address.
    const at = process.platform === "win32" ? address : "0.0.0.0";
    socket.bind(port, at, () => {
      try {
        socket.addMembership(group, address);
        socket.setMulticastInterface(address);
        socket.setMulticastTTL(255);
        up = true;
        say();
        // Once more, since these can get lost.
        setTimeout(say, 1000).unref();
      } catch {
        socket.close();
      }
      done(up);
    });
  });
  return {
    ready,
    up: () => up,
    close() {
      if (!up) return;
      // Tells the others to forget it.
      socket.send(announcement(name, address, 0), port, group, () =>
        socket.close(),
      );
      up = false;
    },
  };
}
