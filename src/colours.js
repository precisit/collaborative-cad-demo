// The colours of the people in a room. They keep their distance from what colours already mean in the CAD program (blue: selected,
// red: an error, amber: a warning) and from its icons, and from each other. The first ones are given out first.
export const COLOURS = ['#8158dc', '#95af1f', '#fe7b90', '#4ab1c9', '#dfd36a', '#bf7cfe', '#69719e', '#cfc2fb'];
const WITH_WHITE = new Set(['#8158dc', '#69719e']);

/** What somebody's presence says, if it is one of ours: it comes from outside. */
export const ours = (colour) => (COLOURS.includes(colour) ? colour : COLOURS[0]);
/** The colour of a text on it, at least 4.5 : 1. */
export const inkOn = (colour) => (WITH_WHITE.has(colour) ? '#ffffff' : '#10161b');

/** The first colour that nobody has. When all are taken, one that stays the same for this person. */
export const freeColour = (taken, me) => COLOURS.find((c) => !taken.has(c)) ?? COLOURS[me % COLOURS.length];
