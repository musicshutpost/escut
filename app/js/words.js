// Word timing and key words of a text clip. Pure logic, no interface code.

export const wordsOf = text => text.split(/\s+/).filter(Boolean);
/** A word without case and surrounding punctuation, for comparing. */
export const bare = word => word.toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');

/**
 * When each word of the clip starts, in seconds from the start of the clip.
 * `clip.words` holds what was heard: [{w, t}]. The text can be edited afterwards: words that are still
 * there keep their time, and new ones share the gap they were put in.
 */
export function wordTimes(clip) {
  const now = wordsOf(clip.text.value), heard = clip.words;
  if (!heard?.length) {
    // Nothing was heard, so spread the words over the clip by their length.
    const total = now.reduce((n, w) => n + w.length + 1, 0);
    let at = 0;
    return now.map(w => { const t = clip.dur * at / total; at += w.length + 1; return t; });
  }
  if (now.length === heard.length) return heard.map(w => w.t);
  const a = now.map(bare), b = heard.map(x => bare(x.w));
  const same = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) same[i][j] = a[i] === b[j] ? same[i + 1][j + 1] + 1 : Math.max(same[i + 1][j], same[i][j + 1]);
  const times = new Array(a.length).fill(null);
  for (let i = 0, j = 0; i < a.length && j < b.length;) {
    if (a[i] === b[j]) times[i++] = heard[j++].t;
    else if (same[i + 1][j] >= same[i][j + 1]) i++; else j++;
  }
  for (let i = 0; i < times.length; i++) {
    if (times[i] != null) continue;
    let next = i;
    while (next < times.length && times[next] == null) next++;
    const from = i ? times[i - 1] : Math.min(heard[0].t, times[next] ?? Infinity), to = times[next] ?? Math.max(from, clip.dur);
    // A gap at the beginning starts at its first word, any other gap follows the word before it.
    const steps = next - i + (i ? 1 : 0), first = i ? 1 : 0;
    for (let k = i; k < next; k++) times[k] = from + (to - from) * (k - i + first) / steps;
  }
  return times;
}

/** Move the heard words when the clip's left edge moves by `delta` seconds. */
export function shiftWords(clip, delta) {
  if (clip.words) clip.words = clip.words.map(x => ({ ...x, t: x.t - delta }));
}

const COMMON = new Set(`about above after again against almost already always another anything because been before being below between both could does doing down during each even ever every everything from further have having here into itself just know like little make many maybe might more most much must never nothing only other over really same should some something still such than that their them then there these they thing things think this those through today under until very want well were what when where which while will with without would your yours
без более больше будет будто был была были было быть вам вас ведь весь вместе вообще вот время все всегда всего всех всю где даже для его если есть еще ещё или именно иногда как какая какие какой когда конечно который которая которое которые которых кто куда либо лишь между меня мне много может можно мой моя моё мои надо нам нас нашем нашего наша наше наши него нее неё нет нибудь никогда ним них ничего нужно один одна около она они оно опять очень перед пока под после потом потому почему почти при про просто раз разве сам сама само сами самый самая самое свой своя своё свои своем своём своего себе себя сегодня сейчас сказать со совсем так также такая такие такое такой там твой тебе тебя тем теперь тех типа тогда того тоже только том тот три тут уже хорошо хоть хотя чего чей чем через что чтоб чтобы чуть эта эти это этого этой этом этот этому`.split(/\s+/));

/** Suggest what to stress: numbers first, otherwise the longest word that is not a common one. */
export function keyWords(text) {
  const words = wordsOf(text).map(bare).filter(Boolean), numbers = words.filter(w => /\d/.test(w));
  if (numbers.length) return [...new Set(numbers)];
  const best = words.filter(w => w.length > 4 && !COMMON.has(w)).sort((a, b) => b.length - a.length)[0];
  return best ? [best] : [];
}
