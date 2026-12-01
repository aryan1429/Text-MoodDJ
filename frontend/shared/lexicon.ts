/**
 * Mood lexicon for the heuristic engine. Each group lists whole words that
 * share a category, a valence (-1..1) and an arousal (0..1). Matching is on
 * whole tokens only, so "downloading" never matches "down" and "moved" is
 * not a gratitude word (two misreads of the legacy substring matcher).
 *
 * Ambiguous words ("down", "blue", "date", "heart") are only listed inside
 * phrases where their mood meaning is clear.
 */

export type Category = 'joy' | 'love' | 'sadness' | 'anger' | 'fear' | 'surprise' | 'disgust' | 'calm';

export type LexEntry = { cat: Category; v: number; a: number; w: number };

type Group = [cat: Category, valence: number, arousal: number, words: string, weight?: number];

const GROUPS: Group[] = [
  ['joy', 0.8, 0.6, 'happy happier happiest happiness joy joyful glad cheerful delighted delightful pleased proud upbeat optimistic positive great awesome amazing fantastic wonderful excellent brilliant superb terrific fabulous marvelous marvellous beautiful perfect best fun funny smile smiling smiled laugh laughing laughed yay hooray woohoo celebrate celebrating celebration win won winning victory success successful accomplished unstoppable triumphant blessed grateful thankful lucky hopeful content satisfied sunny bright radiant'],
  ['joy', 0.85, 0.9, 'excited exciting thrilled thrilling ecstatic elated euphoric overjoyed pumped hyped stoked buzzing energized energetic party partying dance dancing jubilant exhilarated'],
  ['joy', 0.5, 0.45, 'good nice cool sweet pleasant enjoy enjoyed enjoying', 0.6],
  ['love', 0.85, 0.5, 'love loved loving lovely adore adored adoring crush romantic romance darling sweetheart beloved cherish cherished devoted smitten affection affectionate tender kiss kissed kissing hug hugs hugged cuddle cuddling cuddles valentine wedding honeymoon soulmate'],
  ['sadness', -0.75, 0.25, 'sad sadder saddest sadness unhappy depressed depressing depression cry crying cried tears tearful heartbroken heartbreak miserable gloomy melancholy melancholic sorrow sorrowful grief grieving mourning devastated lonely loneliness isolated empty hopeless helpless hurt hurting pain painful broken lost miss missing missed tired exhausted drained weary numb disappointed disappointing regret regrets sigh goodbye farewell'],
  ['sadness', -0.45, 0.3, 'bad rainy gray grey cloudy gloom alone heavy', 0.5],
  ['anger', -0.8, 0.9, 'angry anger mad furious fury rage raging enraged livid irate outraged pissed hate hated hating hatred annoyed annoying irritated irritating frustrated frustrating frustration resent resentful bitter hostile fuming seething infuriating infuriated'],
  ['fear', -0.7, 0.75, 'scared afraid fear fearful frightened frightening terrified terrifying petrified panic panicked panicking anxious anxiety nervous worried worry worrying uneasy tense dread dreading creepy spooky horror horrified haunted paranoid trembling shaking stressed stress stressful overwhelmed insecure'],
  ['surprise', 0.3, 0.85, 'surprised surprise surprising shocked shock shocking stunned astonished astonishing amazed wow whoa omg unexpected unexpectedly suddenly unbelievable incredible speechless'],
  ['disgust', -0.75, 0.55, 'disgusted disgusting disgust gross yuck yucky ew eww ewww nasty vile revolting repulsive nauseating sickening foul rotten stinks stinky cringe icky ick'],
  ['calm', 0.55, 0.15, 'calm calmer peaceful peace relaxed relaxing chill chilled serene tranquil quiet cozy cosy mellow gentle soothing easygoing zen sleepy lazy unwind'],
];

/** Multi-word expressions, matched before single words (their tokens are then consumed). */
const PHRASES: Group[] = [
  ['joy', 0.9, 0.85, "can't wait|cant wait|cannot wait|over the moon|on cloud nine|best day ever|never been happier|never felt better|couldn't be happier|could not be happier"],
  ['joy', 0.4, 0.45, 'not bad|not too bad', 0.6],
  ['love', 0.9, 0.55, 'in love|head over heels|fell for'],
  ['sadness', -0.75, 0.25, 'feeling down|feel down|felt down|feeling blue|feel blue|felt blue|let down|broke my heart|heart broken|miss you|down bad'],
  ['anger', -0.8, 0.9, 'fed up|sick of|ticked off|pissed off|sick and tired'],
  ['fear', -0.7, 0.8, 'on edge|freaking out|freaked out|scared stiff'],
  ['surprise', 0.35, 0.85, "plot twist|blown away|mind blown|no way|did not see that coming|didn't see that coming|out of nowhere"],
  ['calm', 0.6, 0.15, 'at peace|laid back|slow morning'],
];

const EMOJI: Group[] = [
  ['joy', 0.85, 0.7, '😀 😃 😄 😁 😆 😊 🙂 🥳 🎉 😂 🤣 😎 🤩 ☀'],
  ['love', 0.9, 0.5, '😍 🥰 😘 ❤ 💕 💖 💗 💘 💞 💓 💝 ♥'],
  ['sadness', -0.8, 0.25, '😢 😭 😞 😔 ☹ 🙁 💔 😿 😪 🥀'],
  ['anger', -0.85, 0.95, '😡 😠 🤬 💢 👿'],
  ['fear', -0.7, 0.8, '😱 😨 😰 😧 😟 😬'],
  ['surprise', 0.3, 0.85, '😮 😲 🤯 😯 😳'],
  ['disgust', -0.8, 0.55, '🤢 🤮 😖 🙄'],
  ['calm', 0.6, 0.15, '😌 🧘 😴 🍃'],
];

function build(groups: Group[], split: RegExp): Map<string, LexEntry> {
  const map = new Map<string, LexEntry>();
  for (const [cat, v, a, words, w = 1] of groups) {
    for (const word of words.split(split)) {
      const k = word.trim();
      if (k && !map.has(k)) map.set(k, { cat, v, a, w });
    }
  }
  return map;
}

export const WORDS = build(GROUPS, /\s+/);
export const PHRASE_MAP = build(PHRASES, /\|/);
export const EMOJI_MAP = build(EMOJI, /\s+/);

/** Longest phrase length in tokens (bounds the phrase search). */
export const MAX_PHRASE_TOKENS = Math.max(...[...PHRASE_MAP.keys()].map((p) => p.split(' ').length));

export const NEGATORS = new Set([
  'not', 'no', 'never', 'nor', 'none', 'nothing', 'nobody', 'neither', 'without', 'hardly', 'barely',
  'cannot', 'cant', 'dont', 'doesnt', 'didnt', 'isnt', 'wasnt', 'arent', 'werent', 'wont', 'wouldnt',
  'shouldnt', 'couldnt', 'aint', 'havent', 'hasnt', 'hadnt',
]);

export const INTENSIFIERS = new Set([
  'very', 'so', 'really', 'extremely', 'super', 'incredibly', 'absolutely', 'totally', 'completely',
  'utterly', 'deeply', 'truly', 'insanely', 'too', 'such', 'mega', 'hella', 'seriously', 'genuinely',
  'massively', 'beyond',
]);

/** Single-token diminishers; "a bit", "a little", "kind of" and "sort of" are handled as bigrams. */
export const DIMINISHERS = new Set(['slightly', 'somewhat', 'kinda', 'sorta', 'mildly', 'fairly']);
export const DIMINISHER_BIGRAMS = new Set(['a bit', 'a little', 'kind of', 'sort of', 'a tad']);

/** What a negated word turns into ("not happy" reads as sad, "not scared" as calm). */
export const NEGATION_FLIP: Record<Category, Category> = {
  joy: 'sadness',
  love: 'sadness',
  calm: 'fear',
  sadness: 'calm',
  anger: 'calm',
  fear: 'calm',
  surprise: 'calm',
  disgust: 'calm',
};
