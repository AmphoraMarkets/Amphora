import { pageImage, OG_SIZE } from "@/lib/ogPage";

export const size = OG_SIZE;
export const contentType = "image/png";
export const alt = "Amphora help center";

export default function Image() {
  return pageImage({ eyebrow: "Help center", title: "How to use Amphora.", accent: "Amphora", sub: "Short guides, the words you will see in the app, and what to do when a transaction fails." });
}
