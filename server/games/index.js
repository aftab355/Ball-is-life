'use strict';
const list = [
  require('./mafia'),
  require('./imposter'),
  require('./location'),
  require('./mostlikely'),
  require('./twotruths'),
];
const byId = Object.fromEntries(list.map((g) => [g.id, g]));
const catalog = list.map(({ id, name, emoji, description, minPlayers, maxPlayers }) => ({ id, name, emoji, description, minPlayers, maxPlayers }));
module.exports = { list, byId, catalog };
