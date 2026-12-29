const mongoose = require('mongoose');

const gameSchema = new mongoose.Schema({
    name: { type: String, required: true, unique: true },
    passwordHash: { type: String, required: true },
    createdAt: { type: Date, default: Date.now },
    playedUsers: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
    playedChallenges: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Challenge' }],
    usedRandomNumbers: [{ type: Number }], // Field to track used random numbers
    defaultAudioId: { type: mongoose.Schema.Types.ObjectId, ref: 'Audio', default: null },
    screenState: { type: mongoose.Schema.Types.Mixed, default: null },
    roundNumber: { type: Number, default: 0 },
    openRounds: [{
        _id: false,
        roundId: String,
        number: Number,
        challengeId: mongoose.Schema.Types.ObjectId,
        challengeTitle: String,
        punishment: String,
        durationType: String,
        startedBy: mongoose.Schema.Types.ObjectId,
        startedAt: Date,
        endsAt: Date,
        endsOnRound: Number,
        finishedAt: Date
    }],
    results: [{
        roundId: String,
        number: Number,
        challengeId: mongoose.Schema.Types.ObjectId,
        startedAt: Date,
        challengeTitle: String,
        punishment: String,
        losers: [{ userId: mongoose.Schema.Types.ObjectId, username: String }],
        createdAt: { type: Date, default: Date.now }
    }],
    adminUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, // The Family Admin
    config: {
        manualMode: { type: Boolean, default: false },
        minTime: { type: Number, default: 60 },
        maxTime: { type: Number, default: 300 },
        defaultParticipants: { type: Number, default: 1 }
    }
});

module.exports = mongoose.model('Game', gameSchema);
