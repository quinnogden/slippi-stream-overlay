/**
 * The Setup tab's Wii network card (app/lib/console/): the address it gives
 * the Wii, and what it says is wrong with the link.
 *
 * Every failure here shows only at a venue, after the Wii has been set up
 * with a GameCube pad: an address another device answers on (two devices on
 * one address drop each other at random), a suggestion that moves between
 * scans (the slot typed yesterday no longer matches), or a Wii the PC can't
 * reach with nothing saying why. The probes themselves (WMI, ARP) are checked
 * against the real network by hand; what's pinned is everything they feed.
 */

const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");

const plan = require("../app/lib/console/net-plan");
const { createWiiNetwork, parseBeacon } = require("../app/lib/console/wii-network");

let failed = 0;
const say = (s) => process.stdout.write(s + "\n");
async function test(name, fn) {
  try {
    await fn();
    say(`  ok   ${name}`);
  } catch (err) {
    failed++;
    console.error(`  FAIL ${name}\n       ${err.stack.split("\n").slice(0, 3).join("\n       ")}`);
  }
}

const HOME = { name: "Ethernet", address: "192.168.0.6", mask: "255.255.255.0", gateway: "192.168.0.1", dhcp: true, dhcpServer: "192.168.0.1", dns: ["192.168.0.121", "192.168.0.1"] };
const ICS = { name: "Ethernet 2", address: "192.168.137.1", mask: "255.255.255.0", gateway: null, dhcp: false, dhcpServer: null, dns: [] };
const WII = { mac: "d8:6b:f7:c4:fd:90", nick: "quinn", ip: "192.168.0.153", heard: true };
const WII_WIRE = "8c:ae:4c:ba:29:d7"; // its USB adapter's: what answers ARP
const ROUTER = "a0:ad:9f:67:ff:00";

const homeNeighbours = (extra = []) => new Map([
  ["192.168.0.1", ROUTER], ["192.168.0.121", "6c:1f:f7:3f:f9:c5"], ["192.168.0.153", WII_WIRE],
  ["192.168.0.203", "6c:1f:f7:3f:f9:c6"], ["192.168.0.210", "f8:51:28:ce:00:bc"], ...extra,
]);
const base = { mode: "switch", adapter: HOME, adapters: [HOME], wiis: [WII], remembered: {}, launcher: [] };
const levels = (notes, level) => notes.filter((n) => n.level === level).map((n) => n.text);

(async () => {
  await test("the pick is free, in range and away from the devices answering", () => {
    const neighbours = homeNeighbours();
    const p = plan.plan({ ...base, neighbours });
    assert.strictEqual(p.settings.address, "192.168.0.225", "the middle of the widest free run near the top");
    assert.ok(!neighbours.has(p.settings.address));
    assert.deepStrictEqual([p.settings.mask, p.settings.gateway, p.settings.dns1], ["255.255.255.0", "192.168.0.1", "192.168.0.121"]);
    // Every address answering but one: that one.
    const taken = new Map();
    for (let i = 1; i <= 254; i++) if (i !== 77 && i !== 6) taken.set(`192.168.0.${i}`, `02:00:00:00:00:${i.toString(16).padStart(2, "0")}`);
    assert.strictEqual(plan.plan({ ...base, wiis: [], neighbours: taken }).settings.address, "192.168.0.77");
    taken.set("192.168.0.77", "02:00:00:00:01:00");
    const full = plan.plan({ ...base, wiis: [], neighbours: taken });
    assert.strictEqual(full.settings, null);
    assert.strictEqual(levels(full.notes, "error").length, 1);
  });

  await test("a network visited again keeps its address; one another device took moves, and says so", () => {
    const key = plan.networkKey(HOME, homeNeighbours());
    assert.ok(key.includes(ROUTER), "named by its router's hardware address, so two venues on 192.168.1.x differ");
    const kept = plan.plan({ ...base, neighbours: homeNeighbours(), remembered: { [key]: "192.168.0.60" } });
    assert.strictEqual(kept.settings.address, "192.168.0.60");
    assert.deepStrictEqual(levels(kept.notes, "warn"), []);
    // The Wii on it doesn't count as someone else.
    const onIt = plan.plan({ ...base, wiis: [{ ...WII, ip: "192.168.0.60" }], neighbours: homeNeighbours([["192.168.0.60", WII_WIRE]]), remembered: { [key]: "192.168.0.60" } });
    assert.strictEqual(onIt.settings.address, "192.168.0.60");
    assert.strictEqual(levels(onIt.notes, "ok").length, 1);
    // A phone on it now.
    const moved = plan.plan({ ...base, neighbours: homeNeighbours([["192.168.0.60", "aa:bb:cc:dd:ee:ff"]]), remembered: { [key]: "192.168.0.60" } });
    assert.notStrictEqual(moved.settings.address, "192.168.0.60");
    assert.ok(levels(moved.notes, "warn").some((t) => t.includes("192.168.0.60") && t.includes("aa:bb:cc:dd:ee:ff")));
  });

  await test("the direct cable's address is the same everywhere", () => {
    const p = plan.plan({ ...base, mode: "direct", adapter: ICS, adapters: [HOME, ICS], wiis: [], neighbours: new Map() });
    assert.deepStrictEqual(p.settings, { address: "192.168.137.50", mask: "255.255.255.0", gateway: "192.168.137.1", dns1: "192.168.137.1", dns2: "" });
    assert.strictEqual(plan.chooseAdapter("direct", [HOME, ICS], [], null).adapter, ICS);
    const none = plan.plan({ ...base, mode: "direct", adapter: null, neighbours: new Map() });
    assert.strictEqual(levels(none.notes, "error").length, 1, "no ICS adapter says how to turn sharing on");
    assert.strictEqual(none.settings.address, "192.168.137.50", "and still says what to type into the slot");
    assert.strictEqual(plan.networkKey(ICS, new Map()), "192.168.137.0/24 via no router");
  });

  await test("a Wii the PC can't reach, and a Launcher pointed at an old address, are flagged", () => {
    // Today's case: the Wii still on the cable's static address while on the home network.
    const stale = plan.plan({ ...base, wiis: [{ ...WII, ip: "192.168.137.2" }], neighbours: homeNeighbours(), launcher: [{ ip: "192.168.137.2" }] });
    const warns = levels(stale.notes, "warn");
    assert.ok(warns.some((t) => t.includes("192.168.137.2") && t.includes("isn't on any")));
    assert.ok(warns.some((t) => t.includes("Launcher") && t.includes(stale.settings.address)), "the Launcher goes where the Wii will be");
    // On the switch's network while the card says direct cable.
    const other = plan.plan({ ...base, mode: "direct", adapter: ICS, adapters: [HOME, ICS], neighbours: new Map() });
    assert.ok(levels(other.notes, "warn").some((t) => t.includes("Ethernet's network")));
    // The Wii in reach: the Launcher goes where it is now.
    const now = plan.plan({ ...base, neighbours: homeNeighbours(), launcher: [{ ip: "192.168.137.2" }] });
    assert.ok(levels(now.notes, "warn").some((t) => t.includes("Change it to 192.168.0.153")));
    assert.ok(!levels(plan.plan({ ...base, neighbours: homeNeighbours(), launcher: [{ ip: "192.168.0.153" }] }).notes, "warn").length);
    // Two the Launcher is connected to are silent, and their addresses are fine.
    assert.deepStrictEqual(levels(plan.plan({ ...base, wiis: [], neighbours: homeNeighbours(), launcher: [{ ip: "192.168.0.153" }, { ip: "192.168.0.207" }] }).notes, "warn"), []);
  });

  await test("several Wiis: each has its own line, and no address another has is suggested", () => {
    const two = { mac: "02:00:00:00:00:02", nick: "side", ip: "192.168.0.225", heard: false, connected: true };
    const lost = { mac: "02:00:00:00:00:03", nick: "spare", ip: "10.9.9.9", heard: true };
    const p = plan.plan({ ...base, wiis: [two, WII, { ...WII, nick: "old", ip: "192.168.0.99", heard: false }, lost], neighbours: homeNeighbours() });
    assert.notStrictEqual(p.settings.address, "192.168.0.225", "a Wii that didn't answer the scan is still on it");
    assert.deepStrictEqual(p.notes.map((n) => [n.level, n.text.split(/[,:.]/)[0]]), [["ok", "side"], ["ok", "quinn"], ["ok", "old"], ["warn", "spare is at 10"]]);
    assert.match(p.notes[0].text, /connected/);
    assert.match(p.notes[2].text, /quiet now/);
    // Two in the Launcher, both where they are: nothing to change.
    assert.deepStrictEqual(levels(plan.plan({ ...base, wiis: [two, WII], neighbours: homeNeighbours(), launcher: [{ ip: two.ip }, { ip: WII.ip }] }).notes, "warn"), []);
  });

  await test("switch: the adapter the Wii is heard on, else wired before Wi-Fi; never ICS or a virtual one", () => {
    const wifi = { ...HOME, name: "Wi-Fi", address: "10.0.4.20", mask: "255.255.252.0", gateway: "10.0.4.1" };
    const veth = { ...HOME, name: "vEthernet (Default Switch)", address: "172.30.224.1", gateway: "172.30.224.2" };
    assert.strictEqual(plan.chooseAdapter("switch", [wifi, veth, ICS, HOME], [], null).adapter, HOME);
    assert.strictEqual(plan.chooseAdapter("switch", [wifi, HOME], [{ ip: "10.0.5.9" }], null).adapter, wifi);
    assert.deepStrictEqual(plan.chooseAdapter("switch", [wifi, veth, ICS, HOME], [], null).choices, ["Wi-Fi", "Ethernet"]);
    // A /22 venue network is picked from in the /24 around this PC.
    assert.deepStrictEqual(plan.scanRange(wifi).map(plan.intToIp), ["10.0.4.1", "10.0.4.254"]);
  });

  await test("ARP and SLIP_READY are read as Windows and Nintendont write them", () => {
    const arp = plan.parseArp([
      "Interface: 192.168.0.6 --- 0xb",
      "  Internet Address      Physical Address      Type",
      "  192.168.0.1           a0-ad-9f-67-ff-00     dynamisch",
      "  192.168.0.255         ff-ff-ff-ff-ff-ff     static",
      "  224.0.0.22            01-00-5e-00-00-16     static",
    ].join("\r\n"));
    assert.deepStrictEqual([...arp], [["192.168.0.1", ROUTER]]);
    const beacon = Buffer.alloc(48);
    beacon.write("SLIP_READY", 0, "latin1");
    Buffer.from([0xd8, 0x6b, 0xf7, 0xc4, 0xfd, 0x90]).copy(beacon, 10);
    beacon.write("quinn", 16, "utf8");
    assert.deepStrictEqual(parseBeacon(beacon), { mac: WII.mac, nick: "quinn" });
    assert.strictEqual(parseBeacon(Buffer.from("SLIP_NOT_READY")), null);
  });

  await test("the card remembers the address across a restart, and Another address replaces it", async () => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "wii-net-")), "wii-network.json");
    const probe = { adapters: async () => ({ adapters: [HOME], error: null }), sweep: async () => homeNeighbours() };
    const make = () => createWiiNetwork({ file, emit: () => {}, probe, launcherConsoles: () => ({ consoles: [] }), log: { log() {}, warn() {}, error() {} } });
    const first = make();
    await first.rescan();
    const picked = first.snapshot().settings.address;
    const second = make();
    await second.rescan();
    assert.strictEqual(second.snapshot().settings.address, picked);
    assert.ok(second.another().ok);
    const next = second.snapshot().settings.address;
    assert.notStrictEqual(next, picked);
    const third = make();
    await third.rescan();
    assert.strictEqual(third.snapshot().settings.address, next);
  });

  await test("no address is picked for a network before its own scan has finished", async () => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "wii-net-")), "wii-network.json");
    const wifi = { ...HOME, name: "Wi-Fi", address: "10.0.4.20", mask: "255.255.252.0", gateway: "10.0.4.1" };
    let release;
    const probe = {
      adapters: async () => ({ adapters: [HOME, wifi], error: null }),
      sweep: (adapter) => (adapter === wifi ? new Promise((r) => { release = () => r(new Map([["10.0.4.1", "02:00:00:00:00:01"]])); }) : Promise.resolve(homeNeighbours())),
    };
    const card = createWiiNetwork({ file, emit: () => {}, probe, launcherConsoles: () => ({ consoles: [] }), log: { log() {}, warn() {}, error() {} } });
    await card.rescan();
    assert.strictEqual(card.snapshot().network.name, "Ethernet");
    const switching = card.setAdapter("Wi-Fi");
    assert.ok(switching.ok);
    await new Promise((r) => setImmediate(r));
    const midway = card.snapshot();
    assert.strictEqual(midway.settings, null, "the home network's sweep says nothing about the venue's");
    assert.ok(!Object.keys(JSON.parse(fs.readFileSync(file, "utf8")).networks).some((k) => k.startsWith("10.0.4.")));
    release();
    await card.rescan();
    assert.strictEqual(card.snapshot().network.name, "Wi-Fi");
    assert.ok(card.snapshot().settings.address.startsWith("10.0.4."));
  });

  say(failed ? `\n${failed} failed` : "\nall passed");
  process.exit(failed ? 1 : 0);
})();
