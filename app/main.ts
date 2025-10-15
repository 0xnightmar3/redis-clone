import * as net from "net";
import { Buffer } from "buffer";

import { encodeRESP } from "./utils/strings";
import { commandParser } from "./commands/parser";

const peers: Record<string, net.Socket> = {};

const broadcast = (clients: string[], channel: string, message: string) => {
    clients.forEach(client => {
        if (Object.keys(peers).includes(client) && peers[client].writable)
            peers[client].write(encodeRESP(["message", channel, message]));
    });
};

const server: net.Server = net.createServer((connection: net.Socket) => {
    const key = `${connection.remoteAddress}:${connection.remotePort}`;
    if (!peers[key]) peers[key] = connection;
  // Handle connection
  connection.on("data", (data: Buffer) => {
    const strData = data.toString();
    const response = commandParser(strData, key, broadcast);
    connection.write(response);
  });
});

server.listen(6379, "127.0.0.1");
