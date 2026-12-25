'use strict';
const list = [
  require('./mafia'),
  require('./imposter'),
  require('./location'),
  require('./mostlikely'),
  require('./twotruths'),
  require('./scribble'),
  require('./fakeout'),
  require('./mindreader'),
];
const byId = Object.fromEntries(list.map((g) => [g.id, g]));
const catalog = list.map(({ id, name, emoji, description, minPlayers, maxPlayers, timer }) => ({ id, name, emoji, description, minPlayers, maxPlayers, timer: timer || null }));
module.exports = { list, byId, catalog };
