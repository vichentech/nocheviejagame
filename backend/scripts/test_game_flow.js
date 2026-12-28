// Run only against an isolated test server: TEST_API_URL=http://localhost:5000/api node scripts/test_game_flow.js
const assert = require('node:assert/strict');
const root = process.env.TEST_API_URL;
if (!root) throw new Error('Set TEST_API_URL to an isolated test server. This script creates a game.');
async function request(method, path, body, token, screen) {
    const response = await fetch(root + path, {
        method,
        headers: { 'content-type': 'application/json', ...(token && { 'x-auth-token': token }), ...(screen && { 'x-screen-token': screen }) },
        body: body === undefined ? undefined : JSON.stringify(body)
    });
    const text = await response.text();
    let data;
    try { data = JSON.parse(text); } catch { data = text; }
    return { status: response.status, data };
}
async function main() {
    const name = `Test-${Date.now()}`, password = 'testpass';
    let result = await request('POST', '/auth/game/register', { name, password });
    assert.equal(result.status, 200);
    const gameId = result.data.gameId;
    result = await request('POST', '/auth/user/register', { username: 'Blocked', password, gameId });
    assert.equal(result.status, 403);
    result = await request('POST', '/auth/game/login', { name, password });
    assert.equal(result.data.firstUser, true);
    const gameAccess = result.data.gameAccess;
    assert.ok(gameAccess);
    result = await request('POST', '/auth/user/register', { username: 'Host', password, gameId, gameAccess });
    assert.equal(result.data.user.role, 'family_admin');
    const host = result.data.token, hostId = result.data.user.id;
    result = await request('POST', '/auth/game/login', { name, password });
    assert.equal(result.data.firstUser, false);
    result = await request('POST', '/auth/user/register', { username: 'Player', password, gameId, gameAccess });
    const player = result.data.token, playerId = result.data.user.id;
    result = await request('GET', '/game/random', undefined, player);
    assert.equal(result.status, 403);
    result = await request('POST', '/challenges', { title: 'Reto', text: 'Hacer algo', punishment: 'Una prenda' }, host);
    assert.equal(result.status, 200);
    const challengeId = result.data._id;
    result = await request('GET', '/game/random', undefined, host);
    assert.equal(result.status, 200);
    assert.equal(result.data.victim.username, 'Host');
    result = await request('POST', '/game/screen/link', {}, host);
    const screen = result.data.token;
    assert.ok(screen);
    result = await request('PUT', '/game/screen', { status: 'ANNOUNCING', title: 'Reto' }, host);
    assert.equal(result.status, 204);
    result = await request('GET', '/game/screen', undefined, undefined, screen);
    assert.equal(result.data.state.title, 'Reto');
    result = await request('POST', '/game/results', { roundId: 'round1', challengeId, loserIds: [] }, host);
    assert.equal(result.status, 201);
    result = await request('POST', '/game/results', { roundId: 'round2', challengeId, loserIds: [hostId, playerId] }, host);
    assert.equal(result.status, 201);
    result = await request('POST', '/game/results', { roundId: 'round2', challengeId, loserIds: [playerId] }, host);
    assert.equal(result.status, 409);
    result = await request('GET', '/game/results', undefined, host);
    assert.equal(result.data.results.length, 2);
    assert.equal(result.data.scores.length, 2);
    assert.ok(result.data.scores.every(score => score.losses === 1));
    result = await request('PUT', '/auth/password', { currentPassword: password, newPassword: 'newpass' }, host);
    assert.equal(result.status, 200);
    const form = new FormData();
    form.append('file', new Blob(['test audio'], { type: 'audio/mpeg' }), 'default.mp3');
    let response = await fetch(root + '/audio/default', { method: 'POST', headers: { 'x-auth-token': host }, body: form });
    assert.equal(response.status, 200);
    const familyAudio = await response.json();
    result = await request('POST', '/challenges', { title: 'Grabada', text: '', explanation: { type: 'audio', url: '/uploads/example.webm', filename: 'example.webm' } }, player);
    assert.equal(result.status, 200);
    assert.equal(result.data.explanation.type, 'audio');
    const playerChallenge = result.data._id;
    result = await request('GET', `/game/data/${playerChallenge}`, undefined, host);
    assert.equal(result.data.music._id, familyAudio._id);
    const personalForm = new FormData();
    personalForm.append('file', new Blob(['personal audio'], { type: 'audio/mpeg' }), 'personal.mp3');
    response = await fetch(root + '/audio', { method: 'POST', headers: { 'x-auth-token': player }, body: personalForm });
    assert.equal(response.status, 200);
    const personalAudio = await response.json();
    result = await request('GET', `/game/data/${playerChallenge}`, undefined, host);
    assert.equal(result.data.music._id, personalAudio._id);
    const forbiddenForm = new FormData();
    forbiddenForm.append('file', new Blob(['audio'], { type: 'audio/mpeg' }), 'denied.mp3');
    response = await fetch(root + '/audio/default', { method: 'POST', headers: { 'x-auth-token': player }, body: forbiddenForm });
    assert.equal(response.status, 403);
    console.log('PASS: access, permissions, drawing, TV, results, password, family and personal audio, recorded explanation');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
