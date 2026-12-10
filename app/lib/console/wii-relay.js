/**
 * wii-relay.js — passes one Wii's game on to other programs, the way the
 * Slippi Launcher's console relay does, since the Wii itself takes one client
 * and the app is it. TCP 53741 + the Wii's index; anything that reads a
 * Launcher relay reads this (slippi-js's ConsoleConnection takes it as a
 * "legacy" connection: the replay's bytes, no messages).
 *
 * What's sent is the replay's own commands, whole (the file writer's stream
 * cuts them out), so a program that connects mid-game gets the current game
 * from its start and then each command as it lands, with no half command
 * between. The game's bytes are dropped at its end. A keep-alive goes out
 * when nothing else has for a second: the Launcher drops a connection that is
 * quiet for 20s.
 *
 * Bound to this PC (127.0.0.1) unless `lan`. Off unless turned on.
 */
"use strict";

const net = require("net");
const { slippi } = require("../slippi");

const RELAY_START = 53741;
const IDLE_MS = 1000;

/**
 * @param {{ port: number, lan: boolean, log?: Console }} opts
 * @returns {{ command: (command: number, payload: Uint8Array) => void, close: () => void, info: () => object }}
 */
function createRelay({ port, lan, log = console }) {
  const { Command, NETWORK_MESSAGE } = slippi();
  const clients = new Set();
  let game = [];
  let sentAt = 0;
  let error = null;

  const server = net.createServer((sock) => {
    sock.setNoDelay(true);
    sock.on("error", () => {});
    sock.on("close", () => clients.delete(sock));
    clients.add(sock);
    if (game.length) sock.write(Buffer.concat(game));
  });
  server.on("error", (err) => {
    error = err.code === "EADDRINUSE" ? `Port ${port} is taken by another program` : err.message;
    log.warn(`[wii-link] relay on ${port}: ${error}`);
  });
  server.listen(port, lan ? "0.0.0.0" : "127.0.0.1");

  const keepAlive = setInterval(() => {
    if (Date.now() - sentAt < IDLE_MS) return;
    const ping = Buffer.from(NETWORK_MESSAGE);
    for (const c of clients) c.write(ping);
    sentAt = Date.now();
  }, IDLE_MS);
  keepAlive.unref();

  return {
    command(command, payload) {
      const buf = Buffer.from(payload);
      if (command === Command.MESSAGE_SIZES) game = [];
      game.push(buf);
      for (const c of clients) c.write(buf);
      sentAt = Date.now();
      if (command === Command.GAME_END) game = [];
    },
    close() {
      clearInterval(keepAlive);
      for (const c of clients) c.destroy();
      server.close();
    },
    info: () => ({ port, lan, clients: clients.size, error }),
  };
}

module.exports = { createRelay, RELAY_START };
