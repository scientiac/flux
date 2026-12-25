/** What kind of file a path is, decided by extension (with a content check for unknown ones). */
export type FileKind = 'markdown' | 'gemtext' | 'text' | 'image' | 'video' | 'audio' | 'archive' | 'font' | 'document' | 'binary';

const groups: Record<Exclude<FileKind, 'markdown' | 'gemtext' | 'text'>, string[]> = {
    image: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'heic', 'heif', 'bmp', 'ico', 'tif', 'tiff', 'psd'],
    video: ['mp4', 'mov', 'webm', 'mkv', 'avi', 'm4v', 'wmv', 'flv', '3gp'],
    audio: ['mp3', 'wav', 'ogg', 'oga', 'flac', 'm4a', 'aac', 'opus', 'wma'],
    archive: ['zip', 'gz', 'tgz', 'tar', 'bz2', 'xz', '7z', 'rar', 'zst'],
    font: ['ttf', 'otf', 'woff', 'woff2', 'eot'],
    document: ['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'odt', 'ods', 'odp', 'epub'],
    binary: ['exe', 'dll', 'so', 'dylib', 'bin', 'class', 'jar', 'apk', 'aab', 'wasm', 'o', 'a', 'dmg', 'iso', 'pyc', 'db', 'sqlite'],
};

const byExt = new Map<string, FileKind>();
for (const [kind, exts] of Object.entries(groups)) for (const e of exts) byExt.set(e, kind as FileKind);

export function classifyFile(path: string): FileKind {
    const name = path.split('/').pop() ?? path;
    const dot = name.lastIndexOf('.');
    const ext = dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
    if (ext === 'md' || ext === 'markdown' || ext === 'mdx') return 'markdown';
    if (ext === 'gmi' || ext === 'gemini') return 'gemtext';
    // Everything else (svg, json, toml, yml, html, css, js, dotfiles, extensionless...) is
    // treated as text; the editor double-checks the content once it's loaded.
    return byExt.get(ext) ?? 'text';
}

export const isEditable = (kind: FileKind) => kind === 'markdown' || kind === 'gemtext' || kind === 'text';

/** NUL bytes never appear in text files; a cheap, reliable binary sniff. */
export const looksBinary = (content: string) => content.slice(0, 8000).includes('\u0000');

/** Toast text for files that can't be opened in the text editor. */
export function notEditableMessage(kind: FileKind, name: string): string {
    switch (kind) {
        case 'image': return `${name} is an image and can't be edited as text`;
        case 'video': return `${name} is a video and can't be edited as text`;
        case 'audio': return `${name} is an audio file and can't be edited as text`;
        case 'archive': return `${name} is an archive and can't be edited as text`;
        case 'font': return `${name} is a font file and can't be edited as text`;
        case 'document': return `${name} is a document (PDF/Office) and can't be edited as text`;
        default: return `${name} is a binary file and can't be edited as text`;
    }
}
