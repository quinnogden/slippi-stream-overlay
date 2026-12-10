/**
 * net-probe.js — what this PC's network looks like today, for net-plan.js.
 *
 * - adapters(): each connected adapter's address, mask, router, DNS and
 *   whether DHCP gave it the address. Node knows only the first two, so on
 *   Windows they come from WMI (Win32_NetworkAdapterConfiguration, which reads
 *   the same in every Windows language), named by matching hardware addresses
 *   with Node's list. Anywhere else, Node's list alone, with no router.
 * - sweep(adapter, range): which addresses answer on that network. One UDP
 *   datagram to each makes Windows ask the network who has it (ARP), and a
 *   device answers that whatever its firewall does with pings; then
 *   `arp -a -N` lists who did. Nothing needs to listen on the port (9, discard).
 *   An entry the cache kept from earlier counts too, which only errs on the
 *   side of an address being taken.
 */
"use strict";

const os = require("os");
const dgram = require("dgram");
const { execFile } = require("child_process");
const { parseArp, intToIp } = require("./net-plan");

const WMI = "Get-CimInstance Win32_NetworkAdapterConfiguration -Filter 'IPEnabled=TRUE' | "
  + "Select-Object MACAddress,IPAddress,IPSubnet,DefaultIPGateway,DHCPEnabled,DHCPServer,DNSServerSearchOrder | ConvertTo-Json -Compress";

const run = (file, args) => new Promise((resolve, reject) => {
  execFile(file, args, { timeout: 10000, windowsHide: true, maxBuffer: 4 * 1024 * 1024 }, (err, stdout) => (err ? reject(err) : resolve(stdout)));
});

const isV4 = (n) => (n.family === "IPv4" || n.family === 4) && !n.internal;

/**
 * @returns {Promise<{ adapters: Array<{ name: string, mac: string, address: string, mask: string, gateway: string|null, dhcp: boolean|null, dhcpServer: string|null, dns: string[] }>, error: string|null }>}
 */
async function adapters() {
  const nodeList = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    const net = (list ?? []).find(isV4);
    if (net) nodeList.push({ name, mac: net.mac.toLowerCase(), address: net.address, mask: net.netmask, gateway: null, dhcp: null, dhcpServer: null, dns: [] });
  }
  if (process.platform !== "win32") return { adapters: nodeList, error: null };

  let wmi;
  try {
    const parsed = JSON.parse((await run("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", WMI])) || "[]");
    wmi = Array.isArray(parsed) ? parsed : [parsed];
  } catch (err) {
    return { adapters: nodeList, error: `Couldn't read the adapters' routers from Windows (${err.message.split("\n")[0]})` };
  }
  const v4 = (list) => (Array.isArray(list) ? list : []).filter((s) => /^\d{1,3}(\.\d{1,3}){3}$/.test(s));
  for (const a of nodeList) {
    const w = wmi.find((x) => String(x.MACAddress ?? "").toLowerCase() === a.mac && (x.IPAddress ?? []).includes(a.address));
    if (!w) continue;
    a.gateway = v4(w.DefaultIPGateway)[0] ?? null;
    a.dhcp = !!w.DHCPEnabled;
    a.dhcpServer = v4([w.DHCPServer])[0] ?? null;
    a.dns = v4(w.DNSServerSearchOrder);
  }
  return { adapters: nodeList, error: null };
}

/**
 * @param {{ address: string }} adapter
 * @param {[number, number]} range — scanRange()'s
 * @returns {Promise<Map<string, string>>} ip → hardware address
 */
async function sweep(adapter, [lo, hi]) {
  const socket = dgram.createSocket("udp4");
  socket.on("error", () => { /* an unreachable address: nothing to learn from it */ });
  await new Promise((resolve, reject) => {
    socket.once("error", reject);
    socket.bind(0, adapter.address, () => { socket.off("error", reject); resolve(); });
  });
  const ping = Buffer.from([0]);
  const round = () => {
    for (let n = lo; n <= hi; n++) {
      const ip = intToIp(n);
      if (ip !== adapter.address) socket.send(ping, 9, ip, () => {});
    }
  };
  // Twice: a second ask catches a device that missed the first.
  round();
  await new Promise((r) => setTimeout(r, 1000));
  round();
  await new Promise((r) => setTimeout(r, 1200));
  socket.close();
  return parseArp(await run("arp", ["-a", "-N", adapter.address]));
}

module.exports = { adapters, sweep };
