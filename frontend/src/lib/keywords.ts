/**
 * Client-side mirror of backend/mood_simple.py, used only to explain a result:
 * it finds the keyword that made the server pick its mood so the Deck can
 * highlight it in the user's text. Same lists, same if/elif order, same
 * lowercase substring test, same mapping (excitement, confidence, gratitude
 * and calm all report as joy).
 *
 * The server stays the source of truth. The Deck only shows a highlight when
 * this mirror agrees with the mood the server returned, so if the backend lists
 * drift, the explanation disappears instead of being wrong.
 */
import type { MoodKey } from './moods';

type Rule = { mood: MoodKey; words: readonly string[] };

// Keep in the exact order of the if/elif chain in mood_simple.py.
const RULES: readonly Rule[] = [
  {
    mood: 'love',
    words: [
      'love', 'adore', 'cherish', 'treasure', 'devoted', 'infatuated', 'smitten',
      'romantic', 'passion', 'passionate', 'intimate', 'tender', 'affectionate',
      'caring', 'warm', 'fond', 'attached', 'connected', 'bonded', 'close',
      'special', 'meaningful', 'deep', 'heartfelt', 'sincere', 'genuine',
      'crush', 'attraction', 'chemistry', 'spark', 'relationship', 'partner',
    ],
  },
  {
    mood: 'joy', // excitement
    words: [
      'excited', 'thrilled', 'pumped', 'hyped', 'energetic', 'enthusiastic',
      'eager', 'keen', 'fired up', 'charged', 'electric', 'dynamic', 'lively',
      'spirited', 'animated', 'vivacious', 'exuberant', 'zestful', 'vigorous',
      'intense', 'passionate', 'fervent', 'zealous', 'ardent', 'avid',
    ],
  },
  {
    mood: 'joy', // confidence
    words: [
      'confident', 'sure', 'certain', 'determined', 'strong', 'powerful',
      'bold', 'brave', 'courageous', 'fearless', 'assertive', 'self-assured',
      'poised', 'composed', 'secure', 'capable', 'competent', 'skilled',
      'accomplished', 'successful', 'victorious', 'triumphant', 'winning',
    ],
  },
  {
    mood: 'joy', // gratitude
    words: [
      'grateful', 'thankful', 'appreciative', 'blessed', 'fortunate', 'lucky',
      'privileged', 'honored', 'humbled', 'touched', 'moved', 'inspired',
      'uplifted', 'encouraged', 'supported', 'valued', 'respected', 'loved',
    ],
  },
  {
    mood: 'joy',
    words: [
      'happy', 'joy', 'joyful', 'excited', 'great', 'awesome', 'amazing', 'love', 'fantastic',
      'wonderful', 'brilliant', 'excellent', 'superb', 'delighted', 'thrilled', 'ecstatic',
      'elated', 'cheerful', 'upbeat', 'optimistic', 'positive', 'blessed', 'grateful',
      'content', 'satisfied', 'pleased', 'gleeful', 'merry', 'blissful', 'euphoric',
      'overjoyed', 'radiant', 'beaming', 'buoyant', 'jubilant', 'exhilarated', 'triumphant',
      'victorious', 'successful', 'accomplished', 'proud', 'confident', 'energetic',
      'vibrant', 'alive', 'spirited', 'enthusiastic', 'passionate', 'motivated',
    ],
  },
  {
    mood: 'sadness',
    words: [
      'sad', 'depressed', 'down', 'terrible', 'awful', 'upset', 'cry', 'crying',
      'heartbroken', 'miserable', 'gloomy', 'melancholy', 'sorrowful', 'grief',
      'mourning', 'devastated', 'crushed', 'broken', 'hurt', 'pain', 'anguish',
      'despair', 'hopeless', 'helpless', 'lonely', 'isolated', 'empty', 'void',
      'disappointed', 'let down', 'discouraged', 'defeated', 'lost', 'confused',
      'overwhelmed', 'stressed', 'tired', 'exhausted', 'drained', 'weary',
      'blue', 'low', 'dark', 'heavy', 'numb', 'withdrawn', 'tearful',
    ],
  },
  {
    mood: 'anger',
    words: [
      'angry', 'mad', 'furious', 'hate', 'annoyed', 'frustrated', 'irritated',
      'enraged', 'livid', 'irate', 'outraged', 'infuriated', 'incensed', 'seething',
      'pissed', 'ticked off', 'fed up', 'sick of', 'disgusted', 'appalled',
      'indignant', 'resentful', 'bitter', 'hostile', 'aggressive', 'violent',
      'explosive', 'raging', 'steaming', 'boiling', 'fuming', 'wrathful',
      'vengeful', 'spiteful', 'vindictive', 'contemptuous', 'scornful', 'disdainful',
    ],
  },
  {
    mood: 'fear',
    words: [
      'scared', 'afraid', 'worried', 'anxious', 'fear', 'fearful', 'nervous',
      'terrified', 'petrified', 'horrified', 'panicked', 'paranoid', 'alarmed',
      'startled', 'spooked', 'frightened', 'intimidated', 'threatened', 'vulnerable',
      'insecure', 'uncertain', 'doubtful', 'hesitant', 'apprehensive', 'uneasy',
      'restless', 'agitated', 'jittery', 'tense', 'stressed', 'pressure',
      'overwhelmed', 'claustrophobic', 'phobic', 'dread', 'foreboding', 'ominous',
      'suspicious', 'wary', 'cautious', 'vigilant', 'on edge', 'jumpy',
    ],
  },
  {
    mood: 'surprise',
    words: [
      'surprised', 'shocked', 'amazed', 'wow', 'unexpected', 'astonished',
      'astounded', 'stunned', 'bewildered', 'dumbfounded', 'flabbergasted',
      'speechless', 'blown away', 'mind blown', 'incredible', 'unbelievable',
      'remarkable', 'extraordinary', 'phenomenal', 'spectacular', 'breathtaking',
      'jaw dropping', 'eye opening', 'revelation', 'epiphany', 'realization',
      'discovery', 'breakthrough', 'plot twist', 'sudden', 'abrupt', 'startling',
    ],
  },
  {
    mood: 'joy', // calm (the backend maps calm to joy)
    words: [
      'calm', 'peaceful', 'relaxed', 'chill', 'serene', 'tranquil', 'zen',
      'centered', 'balanced', 'composed', 'collected', 'steady', 'stable',
      'grounded', 'quiet', 'still', 'gentle', 'soft', 'soothing', 'comforting',
      'restful', 'leisurely', 'unhurried', 'patient', 'mindful', 'meditative',
      'reflective', 'contemplative', 'introspective', 'harmonious', 'unified',
    ],
  },
  {
    mood: 'disgust',
    words: [
      'disgusted', 'gross', 'yuck', 'horrible', 'revolting', 'repulsive',
      'nauseating', 'sickening', 'vile', 'foul', 'nasty', 'repugnant',
      'abhorrent', 'loathsome', 'detestable', 'offensive', 'distasteful',
      'unpleasant', 'disagreeable', 'objectionable', 'appalling', 'shocking',
      'disturbing', 'unsettling', 'uncomfortable', 'awkward', 'cringe', 'ick',
    ],
  },
];

export type KeywordMatch = {
  mood: MoodKey;
  /** The keyword as listed (lowercase). */
  keyword: string;
  /** Start index of the match in the original text, or -1 if it can't be mapped back safely. */
  index: number;
};

/**
 * Returns the mood the backend's rule set would pick and the keyword behind it,
 * or `{ mood: 'neutral', keyword: '', index: -1 }` when nothing matches.
 * Within the winning rule, the keyword that appears earliest in the text is
 * reported (the longest one on a tie), so the highlight lands on real words.
 */
export function detectKeyword(text: string): KeywordMatch {
  const lower = text.toLowerCase();
  // Only map indexes back when lowercasing kept the string length (true for
  // ASCII and almost all real input); otherwise skip the highlight.
  const indexSafe = lower.length === text.length;
  for (const rule of RULES) {
    let best: { keyword: string; index: number } | null = null;
    for (const w of rule.words) {
      const i = lower.indexOf(w);
      if (i === -1) continue;
      if (!best || i < best.index || (i === best.index && w.length > best.keyword.length)) {
        best = { keyword: w, index: i };
      }
    }
    if (best) return { mood: rule.mood, keyword: best.keyword, index: indexSafe ? best.index : -1 };
  }
  return { mood: 'neutral', keyword: '', index: -1 };
}
