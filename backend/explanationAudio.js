const { execFile } = require('node:child_process');
const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { promisify } = require('node:util');

const convert = promisify(execFile);
const audioNeedsConversion = /\.(webm|ogg|mp4|m4a|mpeg)$/i;

async function prepareExplanationAudio(filename) {
    if (!/^[a-zA-Z0-9._-]+$/.test(filename) || !audioNeedsConversion.test(filename)) return filename;

    const uploads = path.join(__dirname, 'uploads');
    const output = filename + '.tv.mp3';
    const destination = path.join(uploads, output);
    try {
        await fs.access(destination);
        return output;
    } catch (error) {
        if (error.code !== 'ENOENT') throw error;
    }

    // Publish only after conversion completes so playback cannot see a partial file.
    const temporary = path.join(uploads, '.' + randomUUID() + '.mp3');
    try {
        await convert('ffmpeg', [
            '-nostdin', '-hide_banner', '-loglevel', 'error',
            '-protocol_whitelist', 'file',
            '-format_whitelist', 'matroska,webm,ogg,mov,mp4,m4a,3gp,3g2,mj2,mp3,mpeg',
            '-i', path.join(uploads, filename),
            '-map', '0:a:0', '-map_metadata', '-1', '-vn',
            '-c:a', 'libmp3lame', '-ac', '1', '-ar', '44100', '-b:a', '64k',
            temporary
        ], { timeout: 30000 });
        await fs.rename(temporary, destination);
        return output;
    } finally {
        await fs.rm(temporary, { force: true });
    }
}

module.exports = prepareExplanationAudio;
