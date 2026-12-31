/**
 * Draws the image a trip is shared as onto a canvas. What is on it, and where, is the domain's
 * `ShareImageModel`. This only chooses the look and fits the words to their boxes.
 */
import { DOT_RADIUS, type PhotoId, type ShareImageModel, type ShareLayoutKind, type ShareText } from "../domain";

const FONT = 'Inter, system-ui, -apple-system, "Segoe UI", sans-serif';
const ACCENT = "#0d9488";
const THEMES = {
  light: { paper: "#ffffff", ink: "#1c1c1a", muted: "#5c5c57", map: "#e6eef1" },
  dark: { paper: "#17191b", ink: "#f2f2ee", muted: "#a9a9a2", map: "#252b30" },
};
const WHITE = { ink: "#ffffff", muted: "#e8e8e4" };
/** How much smaller than its box asks a text may be set before it is cut short instead. */
const SMALLEST = 0.8;

export function loadImage(url: string): Promise<HTMLImageElement> {
  const image = new Image();
  image.src = url;
  return image.decode().then(() => image);
}

/** The photo filling its box, the overflow cut off evenly. */
function cover(context: CanvasRenderingContext2D, image: HTMLImageElement, { x, y, width, height }: ShareImageModel["photos"][number]["box"]) {
  const scale = Math.max(width / image.naturalWidth, height / image.naturalHeight);
  const w = width / scale, h = height / scale;
  context.save();
  context.beginPath();
  context.roundRect(x, y, width, height, 16);
  context.clip();
  context.drawImage(image, (image.naturalWidth - w) / 2, (image.naturalHeight - h) / 2, w, h, x, y, width, height);
  context.restore();
}

/** The text at the largest size its box takes, shrunk and then cut short until it fits across. */
function write(context: CanvasRenderingContext2D, { role, text, box, align }: ShareText, color: string, halo: string | undefined) {
  const weight = role === "title" || role === "place" ? 700 : 500;
  const full = box.height * 0.78;
  let size = full, shown = text;
  const font = () => { context.font = `${String(weight)} ${String(size)}px ${FONT}`; };
  font();
  while (context.measureText(shown).width > box.width && size > full * SMALLEST) {
    size -= 1;
    font();
  }
  const characters = Array.from(text);
  while (context.measureText(shown).width > box.width && characters.length > 1) {
    characters.pop();
    shown = `${characters.join("").trimEnd()}…`;
  }
  context.textAlign = align ?? "left";
  context.textBaseline = "middle";
  const x = align === "center" ? box.x + box.width / 2 : align === "right" ? box.x + box.width : box.x;
  const y = box.y + box.height / 2;
  if (halo) {
    context.strokeStyle = halo;
    context.lineWidth = 6;
    context.lineJoin = "round";
    context.strokeText(shown, x, y);
  }
  context.fillStyle = color;
  context.fillText(shown, x, y);
}

/** The route drawn with no map tiles: the stops' dots, joined in order, on a plain ground. */
function drawMap(context: CanvasRenderingContext2D, { box, dots }: NonNullable<ShareImageModel["map"]>, ground: string) {
  context.fillStyle = ground;
  context.beginPath();
  context.roundRect(box.x, box.y, box.width, box.height, 24);
  context.fill();
  context.strokeStyle = ACCENT;
  context.lineWidth = 6;
  context.lineJoin = "round";
  context.beginPath();
  for (const d of dots) context.lineTo(d.x, d.y);
  context.stroke();
  for (const d of dots) {
    context.fillStyle = ACCENT;
    context.strokeStyle = "#ffffff";
    context.lineWidth = 4;
    context.beginPath();
    context.arc(d.x, d.y, DOT_RADIUS, 0, 2 * Math.PI);
    context.fill();
    context.stroke();
    context.fillStyle = "#ffffff";
    context.font = `700 ${String(DOT_RADIUS + 4)}px ${FONT}`;
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillText(String(d.number), d.x, d.y);
  }
}

export function paintShareImage(canvas: HTMLCanvasElement, model: ShareImageModel, layout: ShareLayoutKind, images: ReadonlyMap<PhotoId, HTMLImageElement>): void {
  canvas.width = model.width;
  canvas.height = model.height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("This browser cannot draw the image");
  const theme = THEMES[model.theme];
  context.fillStyle = theme.paper;
  context.fillRect(0, 0, model.width, model.height);
  for (const photo of model.photos) {
    const image = images.get(photo.id);
    if (image) cover(context, image, photo.box);
  }
  // A postcard's words lie over its photo, so they are light on a shade whatever the theme.
  const over = layout === "postcard";
  const [photo] = model.photos;
  if (over && photo && model.texts.length > 0) {
    const { x, y, width, height } = photo.box;
    const from = Math.min(...model.texts.map((t) => t.box.y)) - 160;
    const shade = context.createLinearGradient(0, from, 0, y + height);
    shade.addColorStop(0, "rgba(0, 0, 0, 0)");
    shade.addColorStop(1, "rgba(0, 0, 0, 0.72)");
    context.fillStyle = shade;
    context.save();
    context.beginPath();
    context.roundRect(x, y, width, height, 16);
    context.clip();
    context.fillRect(x, from, width, y + height - from);
    context.restore();
  }
  if (model.list) {
    context.fillStyle = theme.map;
    context.beginPath();
    context.roundRect(model.list.x, model.list.y, model.list.width, model.list.height, 24);
    context.fill();
  }
  if (model.map) drawMap(context, model.map, theme.map);
  const colors = over ? WHITE : theme;
  for (const text of model.texts) {
    const quiet = text.role === "dates" || text.role === "date" || text.role === "time" || text.role === "mark";
    write(context, text, quiet ? colors.muted : colors.ink, text.role === "map-label" ? theme.map : undefined);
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
