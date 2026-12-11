const groups = {
  OCE: ["AU", "NZ", "FJ", "PG", "WS", "TO", "SB", "VU"],
  AS: ["SG", "PH", "VN", "IN", "CN", "MY", "TH", "ID", "JP", "KR", "TW", "HK", "BD", "PK", "LK", "NP", "AE", "SA", "KH", "MM"],
  NA: ["US", "CA", "MX", "JM"],
  EU: ["GB", "IE", "FR", "DE", "IT", "ES", "PT", "NL", "SE", "NO", "PL", "RU"],
  SA: ["BR", "AR", "CL", "CO", "PE"]
};
const names = new Intl.DisplayNames(["en"], { type: "region" });
const aliases = { KR: "South Korea", MM: "Myanmar", HK: "Hong Kong", TW: "Taiwan" };
const COUNTRY_FLAG_OPTIONS = Object.entries(groups).flatMap(([region, codes]) => codes.map((code) => ({
  code, region, title: aliases[code] || names.of(code),
  emoji: [...code].map((letter) => String.fromCodePoint(0x1f1e6 + letter.charCodeAt(0) - 65)).join("")
}))).concat({ code: "INT", region: "International", title: "International", emoji: "🌐" });

module.exports = { COUNTRY_FLAG_OPTIONS };
