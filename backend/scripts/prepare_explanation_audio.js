const mongoose = require('mongoose');
const Challenge = require('../models/Challenge');
const prepareExplanationAudio = require('../explanationAudio');

async function main() {
    await mongoose.connect(process.env.MONGO_URI);
    let prepared = 0;
    let failed = 0;
    for await (const challenge of Challenge.find({ 'explanation.type': 'audio' }).select('explanation.url').lean().cursor()) {
        const url = challenge.explanation?.url;
        const filename = /^\/uploads\/([a-zA-Z0-9._-]+)$/.exec(url)?.[1];
        if (!filename) continue;
        try {
            if (await prepareExplanationAudio(filename) !== filename) prepared++;
        } catch {
            failed++;
        }
    }
    console.log(`Versiones MP3 listas: ${prepared}. Grabaciones que conservan solo el archivo original por un error: ${failed}.`);
    if (failed) process.exitCode = 1;
}

main().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
}).finally(() => mongoose.disconnect());
