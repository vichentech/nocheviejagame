const mongoose = require('mongoose');

const audioSchema = new mongoose.Schema({
    filename: { type: String, required: true },
    path: { type: String, required: true },
    originalName: { type: String, required: true },
    purpose: { type: String, enum: ['personal', 'family_default'], default: 'personal' },
    duration: {
        type: Number, required: true, min: 5, max: 20, default: 20,
        // Existing personal and family anthems may have been saved with 30 seconds.
        get: value => Math.min(value || 20, 20)
    },
    uploaderId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    gameId: { type: mongoose.Schema.Types.ObjectId, ref: 'Game', required: true },
    createdAt: { type: Date, default: Date.now }
});

audioSchema.set('toJSON', { getters: true });
module.exports = mongoose.model('Audio', audioSchema);
