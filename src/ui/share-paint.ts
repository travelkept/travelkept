/**
 * Draws the image a trip is shared as onto a canvas. What is on it, and where, is the domain's
 * `ShareImageModel`. This only chooses the look and fits the words to their boxes.
 */
import type { PhotoId, ShareImageModel, ShareLayoutKind, ShareText } from "../domain";

const FONT = 'Inter, system-ui, -apple-system, "Segoe UI", sans-serif';
const ACCENT = "#0d9488";
const THEMES = {
  light: { wash: 0.3, paper: "#ffffff", ink: "#1c1c1a", muted: "#5c5c57", tile: "#e6eef1", road: "#f0efea", water: "#e8f1f5", leader: "#8a8a84", frame: "#8a8a84", leaderWidth: 2, leaderRim: 0 },
  // A leader over the darkened map is light and thicker, edged in the paper's colour, so it reads
  // over the map's pale roads and its dark ground alike.
  dark: { wash: 0.55, paper: "#17191b", ink: "#f2f2ee", muted: "#a9a9a2", tile: "#252b30", road: "#22262a", water: "#1c2429", leader: "#d9d9d2", frame: "#77776f", leaderWidth: 3, leaderRim: 7 },
};
type Theme = (typeof THEMES)["light"];
type Box = ShareImageModel["photos"][number]["box"];
/** How far a part's frame stands off its tiles: under half the gap between parts. */
const PART_PAD = 8;
const WHITE = { ink: "#ffffff", muted: "#e8e8e4" };
/** How much smaller than its box asks a text may be set before it is cut short instead. */
const SMALLEST = 0.8;
/** A tile is narrow and a place's name long, so its label shrinks further. */
const SMALLEST_ON_TILE = 0.7;

export function loadImage(url: string): Promise<HTMLImageElement> {
  const image = new Image();
  image.src = url;
  return image.decode().then(() => image);
}

/** The photo filling its box, the overflow cut off evenly. */
function cover(context: CanvasRenderingContext2D, image: HTMLImageElement, { x, y, width, height }: Box, corner: number) {
  const scale = Math.max(width / image.naturalWidth, height / image.naturalHeight);
  const w = width / scale, h = height / scale;
  context.save();
  context.beginPath();
  context.roundRect(x, y, width, height, corner);
  context.clip();
  context.drawImage(image, (image.naturalWidth - w) / 2, (image.naturalHeight - h) / 2, w, h, x, y, width, height);
  context.restore();
}

/**
 * The text, or as much of it as fits followed by "…". A merged route point's "+N" is kept whole at
 * the end, or a long name would hide that the tile stands for more than one log.
 */
export function cutShort(text: string, fits: (shown: string) => boolean): string {
  if (fits(text)) return text;
  const [, name = text, more = ""] = /^(.*?)( \+\d+)$/.exec(text) ?? [];
  const characters = Array.from(name);
  let shown = text;
  while (!fits(shown) && characters.length > 1) {
    characters.pop();
    shown = `${characters.join("").trimEnd()}…${more}`;
  }
  return shown;
}

/**
 * The size and words that fit a text's box: the largest size it takes, shrunk as far as its role
 * allows, and only then cut short.
 */
export function fitText({ role, text, box }: Pick<ShareText, "role" | "text" | "box">, widthAt: (shown: string, size: number) => number): { size: number; shown: string } {
  const full = box.height * 0.78;
  const smallest = full * (role === "tile-label" ? SMALLEST_ON_TILE : SMALLEST);
  let size = full;
  while (widthAt(text, size) > box.width && size > smallest) size -= 1;
  return { size, shown: cutShort(text, (s) => widthAt(s, size) <= box.width) };
}

function write(context: CanvasRenderingContext2D, text: ShareText, color: string) {
  const { role, box, align } = text;
  const weight = role === "title" || role === "place" ? 700 : 500;
  const widthAt = (shown: string, size: number) => {
    context.font = `${String(weight)} ${String(size)}px ${FONT}`;
    return context.measureText(shown).width;
  };
  const { size, shown } = fitText(text, widthAt);
  // Leaves the context set to the size found.
  widthAt(shown, size);
  context.textAlign = align ?? "left";
  context.textBaseline = "middle";
  const x = align === "center" ? box.x + box.width / 2 : align === "right" ? box.x + box.width : box.x;
  const y = box.y + box.height / 2;
  context.fillStyle = color;
  context.fillText(shown, x, y);
}

/** Numbers that look random and are the same every time, so an image is drawn the same again. */
function seeded(seed: number) {
  let state = seed;
  return () => {
    state = (state * 48271) % 2147483647;
    return state / 2147483647;
  };
}

/**
 * Pale lines like roads and a soft band like water behind the route. Decoration only: nothing in it
 * comes from where the trip went, and it lies under everything, too faint to be read as a map.
 */
function drawDecoration(context: CanvasRenderingContext2D, { width, height }: ShareImageModel, top: number, theme: Theme) {
  const random = seeded(width * 31 + height);
  const tall = height - top;
  context.save();
  context.beginPath();
  context.rect(0, top, width, tall);
  context.clip();
  context.lineCap = "round";
  context.strokeStyle = theme.water;
  context.lineWidth = 90;
  context.beginPath();
  context.moveTo(-50, top + tall * 0.68);
  context.bezierCurveTo(width * 0.3, top + tall * 0.52, width * 0.6, top + tall * 0.92, width + 50, top + tall * 0.74);
  context.stroke();
  context.strokeStyle = theme.road;
  for (let i = 0; i < 14; i++) {
    context.lineWidth = i % 4 === 0 ? 12 : 5;
    context.beginPath();
    // Every other one runs across, the rest down.
    const at = random(), bend = random(), end = random();
    if (i % 2 === 0) {
      context.moveTo(0, top + tall * at);
      context.quadraticCurveTo(width / 2, top + tall * bend, width, top + tall * end);
    } else {
      context.moveTo(width * at, top);
      context.quadraticCurveTo(width * bend, top + tall / 2, width * end, height);
    }
    context.stroke();
  }
  context.restore();
}

function stroke(context: CanvasRenderingContext2D, points: readonly { x: number; y: number }[], color: string, width: number) {
  context.strokeStyle = color;
  context.lineWidth = width;
  context.lineJoin = "round";
  context.beginPath();
  for (const p of points) context.lineTo(p.x, p.y);
  context.stroke();
}

function numbered(context: CanvasRenderingContext2D, number: number, x: number, y: number, radius: number) {
  context.fillStyle = ACCENT;
  context.strokeStyle = "#ffffff";
  context.lineWidth = 4;
  context.beginPath();
  context.arc(x, y, radius, 0, 2 * Math.PI);
  context.fill();
  context.stroke();
  context.fillStyle = "#ffffff";
  context.font = `700 ${String(radius + 4)}px ${FONT}`;
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText(String(number), x, y);
}

/**
 * A part's map, muted so the tiles and the route stand out. It fills the part's box exactly, as the
 * dots are placed for it. A browser without canvas filters keeps its colors, under the same wash.
 */
function drawMap(context: CanvasRenderingContext2D, map: CanvasImageSource, { x, y, width, height }: Box, theme: Theme) {
  context.save();
  context.beginPath();
  context.roundRect(x, y, width, height, 20 - PART_PAD);
  context.clip();
  context.filter = "saturate(0.6)";
  context.drawImage(map, x, y, width, height);
  context.filter = "none";
  context.globalAlpha = theme.wash;
  context.fillStyle = theme.paper;
  context.fillRect(x, y, width, height);
  context.restore();
}

/** The route: dashed between parts, the line through each part's dots, leaders, then dots and tiles. */
function drawRoute(context: CanvasRenderingContext2D, model: ShareImageModel, route: NonNullable<ShareImageModel["route"]>, images: ReadonlyMap<PhotoId, HTMLImageElement>, maps: PartMaps) {
  const theme = THEMES[model.theme];
  if (route.decoration) drawDecoration(context, model, Math.min(...route.parts.map((p) => p.box.y)), theme);
  route.parts.forEach(({ box }, i) => {
    const map = maps[i];
    if (map) drawMap(context, map, box, theme);
  });
  // Places far apart are drawings of their own, each in a frame, as is any map.
  if (route.parts.length > 1 || route.parts.some((p) => p.map)) {
    context.strokeStyle = theme.frame;
    context.lineWidth = 2;
    for (const { box } of route.parts) {
      context.beginPath();
      context.roundRect(box.x - PART_PAD, box.y - PART_PAD, box.width + 2 * PART_PAD, box.height + 2 * PART_PAD, 20);
      context.stroke();
    }
  }
  context.setLineDash([14, 14]);
  for (const { points } of route.connectors) stroke(context, points, ACCENT, 4);
  context.setLineDash([]);
  // A rim of paper keeps the decoration off the line.
  for (const { points } of route.lines) stroke(context, points, theme.paper, 14);
  for (const { points } of route.lines) stroke(context, points, ACCENT, 6);
  if (theme.leaderRim > 0) for (const { from, to } of route.leaders) stroke(context, [from, to], theme.paper, theme.leaderRim);
  for (const { from, to } of route.leaders) stroke(context, [from, to], theme.leader, theme.leaderWidth);
  for (const dot of route.dots) numbered(context, dot.number, dot.x, dot.y, dot.radius);
  for (const { number, box, photo, label } of route.tiles) {
    context.save();
    context.beginPath();
    context.roundRect(box.x, box.y, box.width, box.height, 14);
    context.fillStyle = theme.tile;
    context.fill();
    context.clip();
    const image = photo === undefined ? undefined : images.get(photo);
    if (image) cover(context, image, box, 14);
    if (label !== undefined) {
      const text = model.texts.find((t) => t.role === "tile-label" && t.box.y > box.y && t.box.y < box.y + box.height && t.box.x > box.x && t.box.x < box.x + box.width);
      if (text) {
        context.fillStyle = "rgba(0, 0, 0, 0.62)";
        context.fillRect(box.x, text.box.y - 4, box.width, box.y + box.height - text.box.y + 4);
      }
    }
    context.restore();
    numbered(context, number, box.x + 26, box.y + 26, 20);
  }
}

/** The map drawn for each part of a route, in the parts' order. */
type PartMaps = readonly (CanvasImageSource | undefined)[];

export function paintShareImage(canvas: HTMLCanvasElement, model: ShareImageModel, layout: ShareLayoutKind, images: ReadonlyMap<PhotoId, HTMLImageElement>, maps: PartMaps = []): void {
  canvas.width = model.width;
  canvas.height = model.height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("This browser cannot draw the image");
  const theme = THEMES[model.theme];
  context.fillStyle = theme.paper;
  context.fillRect(0, 0, model.width, model.height);
  if (model.route) drawRoute(context, model, model.route, images, maps);
  else {
    // A collage's photos meet each other and the image's edges, so they have square corners.
    for (const photo of model.photos) {
      const image = images.get(photo.id);
      if (image) cover(context, image, photo.box, layout === "collage" ? 0 : 16);
    }
  }
  // A postcard's and a collage's words lie over their photos, so they are light on a shade whatever
  // the theme.
  const over = layout !== "route";
  if (over && model.photos.length > 0 && model.texts.length > 0) {
    const edge = layout === "postcard" ? 24 : 0;
    const from = Math.min(...model.texts.map((t) => t.box.y)) - 160;
    const shade = context.createLinearGradient(0, from, 0, model.height - edge);
    shade.addColorStop(0, "rgba(0, 0, 0, 0)");
    shade.addColorStop(1, "rgba(0, 0, 0, 0.72)");
    context.fillStyle = shade;
    context.save();
    context.beginPath();
    context.roundRect(edge, edge, model.width - 2 * edge, model.height - 2 * edge, edge && 16);
    context.clip();
    context.fillRect(0, from, model.width, model.height - from);
    context.restore();
  }
  for (const text of model.texts) {
    const colors = over || text.role === "tile-label" ? WHITE : theme;
    const quiet = text.role === "summary" || text.role === "date" || text.role === "time" || text.role === "mark" || text.role === "credit";
    write(context, text, quiet ? colors.muted : colors.ink);
  }
}

/**
 * The image as a file. Made at once rather than with toBlob, which Chromium runs only when the page
 * is idle and so can keep waiting for seconds while the map behind the dialog keeps drawing.
 */
export function canvasBlob(canvas: HTMLCanvasElement, type: "image/jpeg" | "image/png"): Promise<Blob> {
  try {
    const url = canvas.toDataURL(type, 0.92);
    const prefix = `data:${type};base64,`;
    if (!url.startsWith(prefix)) throw new Error(`The browser could not make a ${type} image`);
    const text = atob(url.slice(prefix.length));
    const bytes = new Uint8Array(text.length);
    for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
    return Promise.resolve(new Blob([bytes], { type }));
  } catch (error) {
    return Promise.reject(error instanceof Error ? error : new Error(String(error)));
  }
}
