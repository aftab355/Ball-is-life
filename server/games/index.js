'use strict';
const list = [
  require('./mafia'),
  require('./imposter'),
  require('./questionswap'),
  require('./rememberwhen'),
  require('./location'),
  require('./mostlikely'),
  require('./twotruths'),
  require('./mindreader'),
  require('./lastcard'),
  require('./tycoon'),
];
const byId = Object.fromEntries(list.map((g) => [g.id, g]));
const catalog = list.map(({ id, name, emoji, description, minPlayers, maxPlayers, timer, options, ownPage }) => ({
  id, name, emoji, description, minPlayers, maxPlayers, timer: timer || null, options: options || [], ownPage: ownPage || null,
}));

// Lobby options a game declares, e.g. { key: 'pack', label: 'Word pack', choices: [{ value, label }], default }.
// A text option ({ type: 'text' }) can be marked secret: only the host ever sees its value.
function defaultOptions(game) {
  const out = {};
  for (const o of game.options || []) out[o.key] = o.default;
  return out;
}

function setOption(game, options, key, value) {
  const o = (game.options || []).find((x) => x.key === key);
  if (!o) return 'Unknown setting.';
  if (o.type === 'text') { options[key] = String(value == null ? '' : value).slice(0, o.maxLength || 2000); return null; }
  const choice = o.choices.find((c) => String(c.value) === String(value));
  if (!choice) return 'Pick one of the listed options.';
  options[key] = choice.value;
  return null;
}

// What players may see of the options: secret text stays with the host.
function publicOptions(game, options, isHost) {
  const out = {};
  for (const o of game.options || []) out[o.key] = o.secret && !isHost ? (options[o.key] ? '(set)' : '') : options[o.key];
  return out;
}

module.exports = { list, byId, catalog, defaultOptions, setOption, publicOptions };
