import { Duplex } from "node:stream";
import { createServer } from "node:http";
import { app } from "../src/server/api";
// Drive Node's HTTP parser and Express using an in-memory socket. No open TCP port.
export async function request(
  method: string,
  path: string,
  body?: string | Buffer,
  cookie = "",
  mime = "application/json",
) {
  const bytes = Buffer.from(body || "");
  const h = [
    method + " " + path + " HTTP/1.0",
    "Host: localhost",
    "Connection: close",
    "Content-Type: " + mime,
    "Content-Length: " + bytes.length,
  ];
  if (cookie) h.push("Cookie: " + cookie);
  const output: Buffer[] = [];
  const socket = new Duplex({
    read() {},
    write(chunk, _encoding, done) {
      output.push(Buffer.from(chunk));
      done();
    },
  });
  const server = createServer(app);
  const done = new Promise<void>((resolve, reject) => {
    socket.on("finish", resolve);
    socket.on("error", reject);
  });
  server.emit("connection", socket);
  socket.push(Buffer.concat([Buffer.from(h.join("\r\n") + "\r\n\r\n"), bytes]));
  await done;
  socket.destroy();
  const wire = Buffer.concat(output).toString("utf8"),
    split = wire.indexOf("\r\n\r\n"),
    headers = wire.slice(0, split),
    text = wire.slice(split + 4);
  return {
    status: Number(headers.split(" ")[1]),
    headers,
    text,
    json: () => JSON.parse(text),
    cookie: headers.match(/^Set-Cookie: ([^;]+)/im)?.[1] || cookie,
  };
}
