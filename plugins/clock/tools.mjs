const ZONES = [
  "America/Los_Angeles",
  "America/New_York",
  "Europe/London",
  "Europe/Berlin",
  "Asia/Shanghai",
  "Asia/Tokyo",
];

export default {
  async now({ timezones } = {}) {
    const zones = Array.isArray(timezones) && timezones.length ? timezones.filter((zone) => typeof zone === "string").slice(0, 12) : ZONES;
    const at = new Date();
    const lines = zones.map((zone) => {
      const time = new Intl.DateTimeFormat("en-GB", { timeZone: zone, dateStyle: "medium", timeStyle: "medium" }).format(at);
      return `${zone}: ${time}`;
    });
    return { text: `${at.toISOString()} (UTC)\n${lines.join("\n")}`, details: { iso: at.toISOString(), zones } };
  },
};
