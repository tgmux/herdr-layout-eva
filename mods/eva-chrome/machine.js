// Host readouts for the command deck: CPU, memory, network, thermal state, power
// and the watts going into the battery while it charges.
// macOS: one `sh -c` every POLL ms prints every source, split by SEP; no sudo.
// Linux: the same, reading /proc and /sys only (LINUX_SCRIPT); no sudo, no extra packages.
// Windows: one PowerShell run of host.ps1 every WINDOWS_POLL ms.
import { exec, window, appHome } from "herdr";

export const SEP = "@@EVA@@";
const POLL = 5000;
// A PowerShell run costs 1-2 s.
const WINDOWS_POLL = 8000;

const SCRIPT = [
  "pmset -g batt",
  "memory_pressure -Q",
  "sysctl -n kern.memorystatus_vm_pressure_level",
  "sysctl -n hw.ncpu",
  "ps -A -o %cpu=",
  "i=$(route -n get default 2>/dev/null | awk '/interface:/{print $2}'); netstat -ibn -I \"${i:-en0}\"",
  "pmset -g therm",
  "ioreg -rn AppleSmartBattery | grep -E '\"IsCharging\" = |\"BatteryData\" = '",
].join(`; echo ${SEP}; `);

export function parseBattery(text) {
  const external = !/'Battery Power'/.test(text);
  const cell = text.match(/(\d+)%;\s*([^;]+);\s*(?:(\d+):(\d+) remaining)?/);
  if (!cell) return { percent: null, external, remaining: null };
  const discharging = cell[2].trim() === "discharging";
  const remaining =
    discharging && cell[3] != null
      ? Number(cell[3]) * 60 + Number(cell[4])
      : null;
  return { percent: Number(cell[1]), external, remaining };
}

const PRESSURE = { 1: "normal", 2: "warn", 4: "critical" };
export function parseMemory(text, level) {
  const free = text.match(/free percentage:\s*(\d+)%/);
  if (!free) return null;
  return {
    used: 100 - Number(free[1]),
    pressure: PRESSURE[level.trim()] ?? "normal",
  };
}

// ps %cpu is per core: the sum over all processes, divided by the core count.
export function parseCpu(cores, ps) {
  const total = ps
    .split("\n")
    .reduce((sum, value) => sum + (Number(value) || 0), 0);
  return Math.min(100, total / (Number(cores) || 1));
}

// netstat lists an interface once per address with the same counters: read the link row only.
export function parseNet(text) {
  const row = text.split("\n").find((l) => /<Link#\d+>/.test(l));
  if (!row) return null;
  // ... Ibytes Opkts Oerrs Obytes Coll. Count from the end: Address can be blank.
  const cols = row.trim().split(/\s+/).map(Number);
  return { rx: cols.at(-5), tx: cols.at(-2) };
}

export function netRate(prev, next) {
  if (
    !prev ||
    !next ||
    next.at <= prev.at ||
    next.rx < prev.rx ||
    next.tx < prev.tx
  )
    return null;
  const seconds = (next.at - prev.at) / 1000;
  return {
    rx: (next.rx - prev.rx) / seconds,
    tx: (next.tx - prev.tx) / seconds,
  };
}

// Watts into the battery (BatteryData.BatteryPower, mW), only while charging.
// The battery gauge refreshes it every 20-60 s. No battery (a desktop Mac): null.
export function parseCharge(text) {
  if (!/"IsCharging" = Yes/.test(text)) return null;
  const mw = text.match(/"BatteryData" = \{[^}]*"BatteryPower"=(\d+)/);
  return mw ? Number(mw[1]) / 1000 : null;
}

// Apple Silicon has no sudo-free temperature reading; pmset only reports throttling.
export function parseThermal(text) {
  const limit = text.match(/CPU_Speed_Limit\s*=\s*(\d+)/);
  const value = limit ? Number(limit[1]) : 100;
  return { throttled: value < 100, limit: value };
}

export function formatBytes(bytes) {
  const k = bytes / 1024;
  if (k < 1000) return `${Math.round(k)}K`;
  if (k < 1024 * 1000) return `${(k / 1024).toFixed(1)}M`;
  return `${(k / 1024 / 1024).toFixed(1)}G`;
}

// macOS estimates whole minutes and revises them often. Count down locally from a
// deadline and take macOS's estimate again only every RESYNC; a lost estimate keeps it.
const RESYNC = 10 * 60000;
function deadline(battery, prev, now) {
  if (!battery || battery.external) return { deadline: null, anchoredAt: null };
  const fresh = prev?.deadline != null && now - prev.anchoredAt < RESYNC;
  if (fresh || (battery.remaining == null && prev?.deadline != null)) return { deadline: prev.deadline, anchoredAt: prev.anchoredAt };
  if (battery.remaining == null) return { deadline: null, anchoredAt: null };
  return { deadline: now + battery.remaining * 60000, anchoredAt: now };
}

export function countdown(deadline, now) {
  const seconds = Math.max(0, Math.round((deadline - now) / 1000));
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60].map(n => String(n).padStart(2, "0")).join(":");
}

// Which supply the 外部 / 内部 plates light: null until the first reading. Low: under 20% on battery.
export function powerSource(m) {
  const battery = m?.battery;
  if (!battery) return { source: null, low: false };
  if (battery.external) return { source: "external", low: false };
  return { source: "internal", low: battery.percent != null && battery.percent < 20 };
}

// Discharging: the deck redraws every second so the countdown ticks.
export const ticking = () => state?.battery?.external === false;

export function snapshot(stdout, prev, now) {
  const [
    batt = "",
    pressure = "",
    level = "",
    cores = "",
    ps = "",
    netstat = "",
    therm = "",
    charge = "",
  ] = stdout.split(SEP).map((s) => s.trim());
  const counters = parseNet(netstat);
  const net = counters && { ...counters, at: now };
  const battery = parseBattery(batt);
  return {
    battery,
    ...deadline(battery, prev, now),
    memory: parseMemory(pressure, level),
    cpu: parseCpu(cores, ps),
    net,
    rate: netRate(prev?.net, net),
    thermal: parseThermal(therm),
    charge: parseCharge(charge),
  };
}

// GetSystemTimes: kernel time includes idle time.
export function cpuLoad(prev, next) {
  if (!prev || !next) return null;
  const total = next.kernel + next.user - (prev.kernel + prev.user);
  const idle = next.idle - prev.idle;
  if (!(total > 0) || idle < 0) return null;
  return Math.max(0, (1 - idle / total) * 100);
}

// GetSystemPowerStatus: ac 0 = on battery, 1 = plugged in, 255 = unknown; percent 255 and
// life -1 (seconds) = unknown. Without a percent there is no battery row to draw: report external.
export function winBattery(raw) {
  const percent = raw.percent <= 100 ? raw.percent : null;
  return {
    percent,
    external: percent == null || raw.ac !== 0,
    remaining: raw.ac === 0 && raw.life >= 0 ? raw.life / 60 : null,
  };
}

// Windows has no memory-pressure level; "available" counts the standby cache, as Task Manager does.
export function winMemory(raw) {
  if (!(raw.memTotal > 0)) return null;
  const used = (1 - raw.memAvail / raw.memTotal) * 100;
  return { used, pressure: used >= 95 ? "critical" : used >= 90 ? "warn" : "normal" };
}

export function winThermal(raw) {
  if (!(raw.maxMhz > 0)) return null;
  const limit = Math.min(100, Math.round((raw.limitMhz / raw.maxMhz) * 100));
  return { throttled: limit < 100, limit };
}

export function snapshotWindows(raw, prev, now) {
  const times = { idle: raw.idle, kernel: raw.kernel, user: raw.user };
  const net = raw.rx != null && raw.tx != null ? { nic: raw.nic, rx: raw.rx, tx: raw.tx, at: now } : null;
  const battery = winBattery(raw);
  return {
    battery,
    ...deadline(battery, prev, now),
    memory: winMemory(raw),
    cpu: cpuLoad(prev?.times, times) ?? prev?.cpu ?? null,
    times,
    net,
    // Another adapter's counters are no baseline.
    rate: prev?.net?.nic === net?.nic ? netRate(prev?.net, net) : null,
    thermal: winThermal(raw),
    // Charging watts are not read on Windows.
    charge: null,
  };
}

// Linux. Each section prints nothing when its source is missing (no battery, no PSI, a
// sensor that won't read), and its parser then reports null or "no battery".
export const LINUX_SCRIPT = [
  "head -n 1 /proc/stat",
  "grep -E '^(MemTotal|MemAvailable):' /proc/meminfo",
  "cat /proc/pressure/memory 2>/dev/null",
  // The default route's interface, then its byte counters.
  "i=$(awk '$2 == \"00000000\" { print $1; exit }' /proc/net/route); [ -n \"$i\" ] && echo \"$i $(cat /sys/class/net/$i/statistics/rx_bytes) $(cat /sys/class/net/$i/statistics/tx_bytes)\"",
  "(cd /sys/class/power_supply 2>/dev/null && grep -sH . */type */scope */online */status */capacity */energy_now */energy_full */charge_now */charge_full */power_now */current_now */voltage_now)",
  "(cd /sys/devices/system/cpu/cpufreq 2>/dev/null && grep -sH . policy*/cpuinfo_max_freq policy*/scaling_max_freq)",
  // One line per hwmon temperature: chip|label|millidegrees|crit millidegrees.
  "for t in /sys/class/hwmon/hwmon*/temp*_input; do [ -r \"$t\" ] || continue; b=${t%_input}; echo \"$(cat ${t%/*}/name 2>/dev/null)|$(cat ${b}_label 2>/dev/null)|$(cat $t 2>/dev/null)|$(cat ${b}_crit 2>/dev/null)\"; done",
].join(`; echo ${SEP}; `);

// /proc/stat's first line, in GetSystemTimes' shape so cpuLoad applies (kernel includes idle).
// iowait counts as idle; guest time is already inside user.
export function parseLinuxCpu(text) {
  const f = text.match(/^cpu\s+(.+)$/m)?.[1].trim().split(/\s+/).map(Number);
  if (!f || f.length < 4 || f.some(Number.isNaN)) return null;
  const [user, nice, system, idle, iowait = 0, irq = 0, softirq = 0, steal = 0] = f;
  return { idle: idle + iowait, kernel: system + irq + softirq + steal + idle + iowait, user: user + nice };
}

// Used is MemAvailable against MemTotal, as free(1) counts it. The red trigger is PSI, Linux's own
// pressure measure (kernel 4.20+): `some` / `full` avg10 is the share of the last 10 s that some /
// all tasks stalled waiting for memory. Without PSI it falls back to Windows' 90% / 95% used.
const PSI_STALL = 10;
export function parseLinuxMemory(meminfo, psi) {
  const kb = (key) => Number(meminfo.match(new RegExp(`^${key}:\\s*(\\d+)`, "m"))?.[1]);
  const total = kb("MemTotal"), available = kb("MemAvailable");
  if (!(total > 0) || Number.isNaN(available)) return null;
  const stall = (kind) => Number(psi.match(new RegExp(`^${kind} avg10=([\\d.]+)`, "m"))?.[1]);
  const some = stall("some"), full = stall("full");
  if (Number.isNaN(some)) return winMemory({ memTotal: total, memAvail: available });
  return {
    used: (1 - available / total) * 100,
    pressure: full >= PSI_STALL ? "critical" : some >= PSI_STALL ? "warn" : "normal",
  };
}

// "<interface> <rx bytes> <tx bytes>"; nothing without a default route.
export function parseLinuxNet(text) {
  const [nic, rx, tx] = text.trim().split(/\s+/);
  const counters = { nic, rx: Number(rx), tx: Number(tx) };
  return nic && Number.isFinite(counters.rx) && Number.isFinite(counters.tx) ? counters : null;
}

// /sys/class/power_supply as `grep -H` lines, "<supply>/<field>:<value>". Batteries in peripherals
// (a wireless mouse, a gamepad) have scope Device and are left out. Energy comes in µWh and µW;
// some batteries report charge in µAh and current in µA instead, and some report a negative
// current while discharging. No system battery (a desktop) reads as external, as on Windows.
const reading = (value) => (value == null || value === "" ? NaN : Number(value));
function minutesLeft(cells) {
  for (const [stock, flow] of [["energy_now", "power_now"], ["charge_now", "current_now"]]) {
    const left = cells.reduce((sum, s) => sum + reading(s[stock]), 0);
    const draw = cells.reduce((sum, s) => sum + Math.abs(reading(s[flow])), 0);
    if (Number.isFinite(left) && draw > 0) return (left / draw) * 60;
  }
  return null;
}
const watts = (s) =>
  Math.abs(reading(s.power_now)) / 1e6 || (Math.abs(reading(s.current_now)) * reading(s.voltage_now)) / 1e12 || 0;

export function parseLinuxPower(text) {
  const supplies = {};
  for (const l of text.split("\n")) {
    const m = l.match(/^([^/]+)\/([a-z_]+):(.*)$/);
    if (m) (supplies[m[1]] ??= {})[m[2]] = m[3].trim();
  }
  const system = Object.values(supplies).filter((s) => s.scope !== "Device");
  const cells = system.filter((s) => s.type === "Battery");
  if (!cells.length) return { battery: { percent: null, external: true, remaining: null }, charge: null };
  // Several batteries (some ThinkPads): weigh each by its size when every one reports it.
  const levels = cells.map((s) => reading(s.capacity));
  const sizes = cells.map((s) => reading(s.energy_full) || reading(s.charge_full));
  const percent = !levels.every(Number.isFinite)
    ? null
    : Math.round(
        sizes.every((n) => n > 0)
          ? levels.reduce((sum, l, i) => sum + l * sizes[i], 0) / sizes.reduce((a, b) => a + b, 0)
          : levels.reduce((a, b) => a + b, 0) / levels.length,
      );
  const mains = system.filter((s) => s.type !== "Battery" && s.online != null);
  const external = mains.length
    ? mains.some((s) => s.online === "1")
    : !cells.some((s) => s.status === "Discharging");
  const charging = cells.filter((s) => s.status === "Charging");
  return {
    battery: { percent, external, remaining: external ? null : minutesLeft(cells) },
    charge: charging.length ? charging.reduce((sum, s) => sum + watts(s), 0) || null : null,
  };
}

// Linux reads the CPU's temperature without sudo (hwmon), so THERM shows °C. Sensors, best
// first: AMD's Tdie, else Tctl (older Threadrippers offset Tctl by up to 27 °C), Intel's package,
// then the generic CPU zones of ARM boards and ACPI. Hot is the sensor's crit, else HOT_C.
// THROTTLED is cpufreq's cap against the top speed, the slowest policy's, as on Windows.
const CPU_SENSORS = [
  ["k10temp", /^Tdie$/],
  ["zenpower", /^Tdie$/],
  ["k10temp", /^Tctl$/],
  ["zenpower", /^Tctl$/],
  ["coretemp", /^Package id \d+$/],
  ["cpu_thermal", /.*/],
  ["acpitz", /.*/],
];
const HOT_C = 95;
export function parseLinuxThermal(freq, temps) {
  const policies = {};
  for (const l of freq.split("\n")) {
    const m = l.match(/^(policy\d+)\/(\w+):(\d+)/);
    if (m) (policies[m[1]] ??= {})[m[2]] = Number(m[3]);
  }
  const caps = Object.values(policies)
    .filter((p) => p.cpuinfo_max_freq > 0 && p.scaling_max_freq > 0)
    .map((p) => p.scaling_max_freq / p.cpuinfo_max_freq);
  const limit = caps.length ? Math.min(100, Math.round(Math.min(...caps) * 100)) : null;
  const sensors = temps
    .split("\n")
    .map((l) => l.split("|"))
    .filter((f) => f.length === 4 && f[2] !== "")
    .map(([chip, label, input, crit]) => ({ chip, label, celsius: Number(input) / 1000, crit: Number(crit) / 1000 }))
    .filter((s) => Number.isFinite(s.celsius));
  let cpu = null;
  for (const [chip, label] of CPU_SENSORS) {
    cpu = sensors.find((s) => s.chip === chip && label.test(s.label));
    if (cpu) break;
  }
  if (limit == null && !cpu) return null;
  return {
    throttled: limit != null && limit < 100,
    limit,
    celsius: cpu ? cpu.celsius : null,
    hot: Boolean(cpu) && cpu.celsius >= (cpu.crit > 0 ? cpu.crit : HOT_C),
  };
}

export function snapshotLinux(stdout, prev, now) {
  const [stat = "", meminfo = "", psi = "", nic = "", power = "", freq = "", temps = ""] = stdout
    .split(SEP)
    .map((s) => s.trim());
  const times = parseLinuxCpu(stat);
  const counters = parseLinuxNet(nic);
  const net = counters && { ...counters, at: now };
  const { battery, charge } = parseLinuxPower(power);
  return {
    battery,
    ...deadline(battery, prev, now),
    memory: parseLinuxMemory(meminfo, psi),
    cpu: cpuLoad(prev?.times, times) ?? prev?.cpu ?? null,
    times,
    net,
    // Another interface's counters are no baseline.
    rate: prev?.net?.nic === net?.nic ? netRate(prev?.net, net) : null,
    thermal: parseLinuxThermal(freq, temps),
    charge,
  };
}

async function readWindows() {
  const r = await exec(
    "powershell",
    ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", `${appHome()}/mods/eva-chrome/host.ps1`],
    { timeout: 30000 },
  );
  if (r.code !== 0) throw new Error(r.stderr || "host.ps1 failed");
  return JSON.parse(r.stdout.trim());
}

let state = null;
export const machine = () => state;

export function startMachine(cx) {
  cx.spawn(async (cx) => {
    // window() is null while the mod loads: until it isn't, polls run the macOS script.
    let platform = null;
    for (;;) {
      platform ??= window()?.platform ?? null;
      try {
        if (platform === "windows") state = snapshotWindows(await readWindows(), state, Date.now());
        else if (platform === "linux") {
          const { stdout } = await exec("sh", ["-c", LINUX_SCRIPT]);
          // A reading the macOS script took before the platform was known is no baseline:
          // on Linux its `ps` sum over a missing core count pins CPU at 100%.
          state = snapshotLinux(stdout, state?.times ? state : null, Date.now());
        } else state = snapshot((await exec("sh", ["-c", SCRIPT])).stdout, state, Date.now());
      } catch {
        // Keep the last reading; the next poll tries again.
      }
      cx.notify();
      await cx.sleep(platform === "windows" ? WINDOWS_POLL : POLL);
    }
  });
}
