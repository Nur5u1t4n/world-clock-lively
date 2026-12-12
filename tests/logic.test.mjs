// Тесты чистой логики из world-clock-lively/index.html.
// Функции извлекаются из исходника (а не копируются), чтобы тесты не расходились с кодом.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const html = readFileSync(join(root, "world-clock-lively", "index.html"), "utf8");

function extractFn(name) {
  const marker = `function ${name}(`;
  const start = html.indexOf(marker);
  assert.notEqual(start, -1, `не нашлась функция ${name}`);
  let depth = 0;
  for (let i = html.indexOf("{", start); i < html.length; i++) {
    if (html[i] === "{") depth++;
    else if (html[i] === "}" && --depth === 0) return html.slice(start, i + 1);
  }
  assert.fail(`не закрылась функция ${name}`);
}

function extractLine(re, label) {
  const m = html.match(re);
  assert.ok(m, `не нашлась строка: ${label}`);
  return m[0];
}

const TZS = [...html.match(/const TZS=\[(.*?)\];/s)[1].matchAll(/"([^"]+)"/g)].map(m => m[1]);
const CITIES = [...html.match(/const RAW=\[(.*?)\];\s*const CITIES/s)[1]
  .matchAll(/\["([^"]+)",\s*([-\d.]+),\s*([-\d.]+),\s*(\d+)\]/g)]
  .map((m, i) => ({ n: m[1], lat: +m[2], lon: +m[3], tz: TZS[+m[4]], r: i }));

const S = { h24: true, home: null };
const factory = new Function("S,CITIES", `
  ${extractLine(/const p2=[^\n]*/, "p2/clamp")}
  ${extractLine(/const byName=[^\n]*/, "byName")}
  ${extractLine(/const wl=[^\n]*/, "wl")}
  ${extractLine(/const fm=[^\n]*/, "fm/tzWarned")}
  ${extractFn("off")}
  ${extractLine(/const TZ_ALIAS=[^\n]*/, "TZ_ALIAS")}
  ${extractFn("autoHome")}
  ${extractLine(/const home=\(\)=>[^\n]*/, "home")}
  ${extractFn("sun")}
  ${extractLine(/const fmtT=[^\n]*/, "fmtT/fmtAP")}
  return { p2, clamp, wl, off, sun, fmtT, fmtAP, autoHome, home };
`);
const { p2, clamp, wl, off, sun, fmtT, fmtAP, autoHome, home } = factory(S, CITIES);

test("wl: долгота приводится к диапазону [-180, 180)", () => {
  assert.equal(wl(190), -170);
  assert.equal(wl(-190), 170);
  assert.equal(wl(180), -180);
  assert.equal(wl(0), 0);
});

test("p2/clamp", () => {
  assert.equal(p2(5), "05");
  assert.equal(p2(12), "12");
  assert.equal(clamp(15, 0, 10), 10);
  assert.equal(clamp(-1, 0, 10), 0);
});

test("off: DST и дробные зоны считаются через Intl", () => {
  const winter = Date.UTC(2026, 0, 15, 12);
  const summer = Date.UTC(2026, 6, 15, 12);
  assert.equal(off("America/New_York", winter), -300);
  assert.equal(off("America/New_York", summer), -240);
  assert.equal(off("Europe/London", winter), 0);
  assert.equal(off("Europe/London", summer), 60);
  assert.equal(off("Asia/Kolkata", winter), 330);   // +5:30
  assert.equal(off("Asia/Kathmandu", winter), 345); // +5:45
  assert.equal(off("Asia/Aqtobe", winter), 300);    // домашняя зона по умолчанию
  assert.equal(off("Europe/Moscow", summer), 180);
});

test("off: неизвестная зона даёт 0 (UTC) и не падает", () => {
  assert.equal(off("Foo/Bar", Date.UTC(2026, 0, 15, 12)), 0);
});

test("autoHome: точное совпадение системной зоны", () => {
  assert.equal(autoHome("Europe/Moscow", Date.UTC(2026, 0, 15, 12)).n, "Москва");
  assert.equal(autoHome("Asia/Tokyo", Date.UTC(2026, 0, 15, 12)).n, "Токио");
});

test("autoHome: алиасы слитых/переименованных зон приводятся к списочным", () => {
  // Казахстан с 2024 — одна зона UTC+5; система может отдавать любое из этих имён
  assert.equal(autoHome("Asia/Qyzylorda", Date.UTC(2026, 0, 15, 12)).tz, "Asia/Aqtobe");
  assert.equal(autoHome("Asia/Almaty", Date.UTC(2026, 0, 15, 12)).tz, "Asia/Aqtobe");
  assert.equal(autoHome("Europe/Kyiv", Date.UTC(2026, 0, 15, 12)).tz, "Europe/Kiev");
});

test("autoHome: для зоны вне списка — совпадение по текущему оффсету", () => {
  const date = Date.UTC(2026, 6, 15, 12);
  const found = autoHome("Asia/Ust-Nera", date); // +10 без DST, в списке нет
  assert.ok(found, "город по оффсету не найден");
  assert.equal(off(found.tz, date), off("Asia/Ust-Nera", date));
});

test("home: явный выбор важнее авто, невалидный откатывается в авто", () => {
  S.home = "Токио";
  assert.equal(home().n, "Токио");
  S.home = "Несуществующий город";
  assert.equal(home().n, autoHome().n);
  S.home = null;
  assert.equal(home().n, autoHome().n);
});

test("lock: камера заблокирована при S.lock во всех путях перемещения", () => {
  assert.ok(extractFn("zoomAt").includes("S.lock"), "zoomAt должен уважать lock");
  assert.ok(extractFn("resetView").includes("S.lock"), "resetView должен уважать lock");
  assert.ok(html.includes('id="lock"'), "нет кнопки блокировки");
  assert.ok(html.includes("\\uFE0E") && html.includes("&#xFE0E;"), "иконка замка должна быть текстовой (монохромной), не цветным эмодзи");
  assert.ok(html.includes('id="lock-cb"'), "нет чекбокса блокировки в панели");
  const def = html.match(/let S=\{([^}]*)\}/)[1];
  assert.match(def, /lock:false/, "lock по умолчанию выключен");
  const props = JSON.parse(readFileSync(join(root, "world-clock-lively", "LivelyProperties.json"), "utf8"));
  assert.equal(props.lock.type, "checkbox");
  assert.equal(props.lock.value, false);
});

test("нет хардкода родного города: дефолт пуст, Петропавловск не фолбэк", () => {
  assert.ok(!html.includes('home:"Петропавловск"'), "home по умолчанию не должен быть конкретикой");
  assert.ok(!html.includes('byName("Петропавловск")'), "фолбэк на конкретный город не должен существовать");
  const props = JSON.parse(readFileSync(join(root, "world-clock-lively", "LivelyProperties.json"), "utf8"));
  assert.equal(props.home.value, "", "в LivelyProperties home по умолчанию пуст (авто)");
});

test("sun: склонение у солнцестояний, долгота в полдень UTC близка к 0", () => {
  const RAD2DEG = 180 / Math.PI; // sun() возвращает радианы, как их ждёт shade()
  const june = sun(Date.UTC(2026, 5, 21, 12));
  assert.ok(Math.abs(june.dec * RAD2DEG - 23.44) < 0.5, `dec=${june.dec * RAD2DEG}`);
  assert.ok(Math.abs(june.lon * RAD2DEG) < 3, `lon=${june.lon * RAD2DEG}`);
  const dec = sun(Date.UTC(2026, 11, 12, 12));
  assert.ok(Math.abs(dec.dec * RAD2DEG + 23.09) < 0.5, `dec=${dec.dec * RAD2DEG}`);
  assert.ok(Math.abs(dec.lon * RAD2DEG) < 3, `lon=${dec.lon * RAD2DEG}`);
});

test("fmtT/fmtAP: 24-часовой и 12-часовой форматы, русский суффикс", () => {
  S.h24 = true;
  assert.equal(fmtT(5, 7), "05:07");
  assert.equal(fmtAP(5), "");
  S.h24 = false;
  assert.equal(fmtT(15, 7), "3:07");
  assert.equal(fmtT(0, 7), "12:07");
  assert.equal(fmtT(12, 7), "12:07");
  assert.equal(fmtAP(0), " ДП");
  assert.equal(fmtAP(11), " ДП");
  assert.equal(fmtAP(12), " ПП");
  assert.equal(fmtAP(23), " ПП");
  S.h24 = true;
});

test("данные: битмаска 240×120, зоны и города согласованы", () => {
  const maskB64 = html.match(/const MASK="([^"]+)"/)[1];
  assert.equal(Buffer.from(maskB64, "base64").length, (240 * 120) / 8);

  const tzs = [...html.match(/const TZS=\[(.*?)\];/s)[1].matchAll(/"([^"]+)"/g)].map(m => m[1]);
  assert.equal(new Set(tzs).size, tzs.length, "дубли зон");

  const raw = html.match(/const RAW=\[(.*?)\];\s*const CITIES/s)[1];
  const cities = [...raw.matchAll(/\["([^"]+)",\s*([-\d.]+),\s*([-\d.]+),\s*(\d+)\]/g)];
  assert.ok(cities.length >= 200, `городов: ${cities.length}`);
  assert.equal(new Set(cities.map(c => c[1])).size, cities.length, "дубли городов");
  for (const [, name, lat, lon, tzIdx] of cities) {
    assert.ok(Number(tzIdx) < tzs.length, `${name}: tz-индекс вне диапазона`);
    assert.ok(Math.abs(+lat) <= 90 && Math.abs(+lon) <= 180, `${name}: координаты`);
  }
  const names = cities.map(c => c[1]);
  for (const required of ["Алматы", "Москва", "Токио", "Петропавловск"]) {
    assert.ok(names.includes(required), `нет ожидаемого города: ${required}`);
  }
});

test("пакет Lively: миниатюра превью существует и указана в LivelyInfo, версии согласованы", () => {
  const info = JSON.parse(readFileSync(join(root, "world-clock-lively", "LivelyInfo.json"), "utf8"));
  assert.equal(info.Thumbnail, "lively_t.jpg");
  const thumbPath = join(root, "world-clock-lively", info.Thumbnail);
  assert.ok(existsSync(thumbPath), "нет файла миниатюры");
  assert.ok(statSync(thumbPath).size > 10000, "миниатюра подозрительно маленькая");
  const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  assert.equal(info.AppVersion, `${pkg.version}.0`, "AppVersion должен соответствовать package.json");
});

test("lively persistence: панель предупреждает про временный профиль и даёт скопировать список в Customize", () => {
  assert.ok(html.includes('id="persist-note"'), "нет подсказки о сохранении");
  assert.ok(html.includes("включите Disk cache"), "подсказка должна первым пунктом предлагать Disk cache");
  assert.ok(html.includes('id="copy-cities"'), "нет кнопки копирования списка");
  assert.ok(html.includes("livelyHost=true"), "флаг хоста Lively не выставляется в слушателе свойств");
  assert.ok(html.includes("navigator.clipboard.writeText"), "нет копирования списка городов");
  const readme = readFileSync(join(root, "README.md"), "utf8");
  assert.ok(readme.includes("Disk cache"), "README должен объяснять про Disk cache");
});

test("корневой файл синхронизирован с источником (npm run build)", () => {
  const built = readFileSync(join(root, "world-clock-wallpaper.html"));
  const source = readFileSync(join(root, "world-clock-lively", "index.html"));
  assert.ok(built.equals(source), "world-clock-wallpaper.html устарел — запустите npm run build");
});
