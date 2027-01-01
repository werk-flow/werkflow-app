import { viewName, type View } from './screen-comparison';

/** One view on the contact sheet: the design beside the screen, each an image or the reason there is none. */
export type SheetPair = View & { capture: string; design: SheetImage; screen: SheetImage };
type SheetImage = { image: string } | { problem: string };

const escaped = (text: string): string =>
  text.replace(/[&<>"]/g, (character) => `&#${character.charCodeAt(0)};`);

const figure = (side: 'Design' | 'Screen', view: string, content: SheetImage): string => {
  const label = `<figcaption><b>${side}</b> ${escaped(view)}</figcaption>`;
  const body =
    'image' in content
      ? `<a href="${escaped(content.image)}"><img src="${escaped(content.image)}" alt=""></a>`
      : `<p class="missing">Missing: ${escaped(content.problem)}</p>`;
  return `<figure>${label}${body}</figure>`;
};

/** The page of the contact sheet: one block per capture and width, the design left of the screen in each theme. */
export function contactSheet(title: string, pairs: readonly SheetPair[]): string {
  const blocks = Map.groupBy(pairs, ({ capture, width }) => `${capture} ${width}`);
  const sections = [...blocks.values()].map((views) => {
    const [first] = views;
    const phone = first !== undefined && first.width < 768;
    const figures = views.flatMap((view) => [
      figure('Design', viewName(view), view.design),
      figure('Screen', viewName(view), view.screen),
    ]);
    const heading = first ? `${first.capture}, ${first.width} px` : '';
    return `<section class="${phone ? 'phone' : 'desktop'}"><h2>${escaped(heading)}</h2><div>${figures.join('')}</div></section>`;
  });
  return `<!doctype html><html lang="en"><meta charset="utf-8"><title>${escaped(title)}</title><style>
body{margin:0;padding:24px;width:2000px;box-sizing:border-box;background:#fff;color:#111;font:14px/1.4 system-ui,sans-serif}
h1{font-size:22px;margin:0 0 8px}h2{font-size:16px;margin:24px 0 8px}
section div{display:grid;gap:16px;align-items:start}
.desktop div{grid-template-columns:repeat(4,1fr)}.phone div{grid-template-columns:repeat(4,300px)}
figure{margin:0}figcaption{margin-bottom:4px}img{display:block;width:100%;outline:1px solid #888}
.missing{margin:0;padding:32px 12px;border:2px dashed #b00020;color:#b00020}
</style><h1>${escaped(title)}</h1>${sections.join('')}</html>`;
}
