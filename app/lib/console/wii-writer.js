/**
 * wii-writer.js — writes one Wii's stream into .slp files, a file per game
 * (slippi-js's SlpFileWriter, the piece the Slippi Launcher uses), with what the
 * app needs on top:
 *
 *   - A Wii reset mid-game sends a new game with no end to the last: the file
 *     that's open is closed first, or its length would never be written.
 *   - Each game goes to the folder that's right when it starts.
 *   - A game cut off by an app restart is picked up again in the same file
 *     (`resume`), so what follows it (our own player) sees it pause and go on.
 */
"use strict";

const fs = require("fs");
const { slippi } = require("../slippi");

const HEADER = 15; // "{U\x03raw[$U#l" and the raw length, 0 until the file is closed
const MESSAGE_SIZES = 0x35;
const GAME_END = 0x39;

/** How much of an unfinished file is whole commands, and whether the game ended: { bytes, ended }, or null when it isn't one. */
function wholeCommands(file) {
  if (file.length < HEADER + 2 || file.toString("latin1", 0, 11) !== "{U\x03raw[$U#l" || file.readUInt32BE(11) !== 0) return null;
  const raw = file.subarray(HEADER);
  if (raw[0] !== MESSAGE_SIZES || raw.length < raw[1] + 1) return null;
  const sizes = new Map();
  for (let i = 2; i < raw[1]; i += 3) sizes.set(raw[i], raw.readUInt16BE(i + 1));
  let at = raw[1] + 1;
  let ended = false;
  while (at < raw.length && !ended) {
    const size = sizes.get(raw[at]);
    if (size === undefined || at + size + 1 > raw.length) break;
    ended = raw[at] === GAME_END;
    at += size + 1;
  }
  return { bytes: at, ended };
}

/** @param {{ folder: () => string, nick: string }} o — folder: where the next game goes */
function createWriter({ folder, nick }) {
  const { SlpFile, SlpFileWriter } = slippi();

  /** A file already begun: written on from its end. */
  class BegunFile extends SlpFile {
    _initializeNewGame(filePath) {
      this.fileStream = fs.createWriteStream(filePath, { flags: "a" });
    }
  }

  class Writer extends SlpFileWriter {
    _handleNewGame() {
      if (this.begun) {
        this.currentFile = new BegunFile(this.begun, this.processor);
        return;
      }
      this._handleEndGame();
      const folderPath = folder();
      fs.mkdirSync(folderPath, { recursive: true });
      this.updateSettings({ folderPath });
      super._handleNewGame();
    }

    _writePayload(payload) {
      if (!this.begun) super._writePayload(payload);
    }

    _handleEndGame() {
      if (!this.begun) super._handleEndGame();
    }

    /** Bytes of the game being written, or 0. */
    written() {
      return this.currentFile?.rawDataLength ?? 0;
    }

    /**
     * Picks up a game an earlier run of the app left open. What's in the file is
     * read again, so the file ends up with everything about the game.
     * @returns {{ bytes: number, since: number }|null} the bytes it has; null: nothing to go on with (a game that was over is closed)
     */
    resume(file) {
      let data;
      let since;
      try {
        data = fs.readFileSync(file);
        since = fs.statSync(file).birthtimeMs;
      } catch { return null; }
      const whole = wholeCommands(data);
      if (!whole) return null;
      if (HEADER + whole.bytes < data.length) fs.truncateSync(file, HEADER + whole.bytes);
      this.begun = file;
      try {
        this.processor.process(new Uint8Array(data.subarray(HEADER, HEADER + whole.bytes)));
      } finally {
        this.begun = null;
      }
      this.currentFile.rawDataLength = whole.bytes;
      this.currentFile.setMetadata({ startTime: new Date(since) });
      if (whole.ended) {
        this.endCurrentFile();
        return null;
      }
      return { bytes: whole.bytes, since };
    }
  }
  return new Writer({ folderPath: folder(), consoleNickname: nick });
}

module.exports = { createWriter, wholeCommands };
