/** Card previews for posts: front-matter title, a plain-text snippet and the first image. */
export type Preview = { title?: string; text: string; image?: string };

const memo = new Map<string, Preview>();

/** `key` must change whenever `content` does (a blob SHA, or draft id + timestamp). */
export function previewOf(key: string, content: string): Preview {
    let p = memo.get(key);
    if (!p) {
        p = build(content);
        if (memo.size > 500) memo.delete(memo.keys().next().value!);
        memo.set(key, p);
    }
    return p;
}

function build(content: string): Preview {
    let front = '';
    let body = content;
    const fm = content.match(/^(---|\+\+\+)[ \t]*\r?\n([\s\S]*?)\r?\n\1[ \t]*(?:\r?\n|$)/);
    if (fm) {
        front = fm[2];
        body = content.slice(fm[0].length);
    }
    const field = (names: string) => front.match(new RegExp(`^\\s*(?:${names})\\s*[:=]\\s*["']?(.+?)["']?\\s*$`, 'im'))?.[1]?.trim();

    const image =
        field('image|cover|thumbnail|featured_image|banner') ||
        body.match(/!\[[^\]]*\]\(\s*<?([^)\s>]+)>?(?:\s+["'][^"']*["'])?\s*\)/)?.[1] ||
        body.match(/<img[^>]*\ssrc=["']([^"']+)["']/i)?.[1];

    const text = body
        .replace(/```[\s\S]*?```/g, ' ')
        .replace(/<a [^>]*>(.*?)<\/a>/gi, '$1')
        .replace(/<[^>]+>/g, ' ')
        .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
        .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
        .replace(/\[_([\s\S]*?)_\]/g, '$1')
        .replace(/^#{1,6}\s+/gm, '')
        .replace(/^\s*>\s?/gm, '')
        .replace(/^\s*[-*+]\s+/gm, '• ')
        .replace(/[*_~`]+/g, '')
        .replace(/[ \t]+\n/g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim()
        .slice(0, 420);

    return { title: field('title'), text, image };
}
