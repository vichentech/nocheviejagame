const mongoose = require('mongoose');

// A short code can only attach a game. Reading the screen requires the separate token.
const schema = new mongoose.Schema({
    _id: String,
    code: { type: String, unique: true, sparse: true },
    gameId: { type: mongoose.Schema.Types.ObjectId, unique: true, sparse: true },
    name: String,
    expiresAt: { type: Date, expires: 0, required: true },
    lastSeen: Date,
    state: mongoose.Schema.Types.Mixed,
    feedback: { playId: String, status: String }
}, { versionKey: false });

module.exports = mongoose.model('TvSession', schema);
