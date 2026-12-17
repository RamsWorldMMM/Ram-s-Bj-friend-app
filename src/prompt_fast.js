/* The quick coach: what "Analyse with Gemini" asks for since v1.4.24.
 *
 * Ram wanted it fast, and only about strategy, his behaviour and what to do
 * next. The long brief (prompt.js) made Gemini read ~37,000 tokens and write
 * ~4,500 across thirteen sections, 21-29 s on the live site; most of what it
 * wrote (books, accuracy, finance and risk narratives, a per-mistake
 * breakdown) the app now works out itself. This asks for five short answers
 * from a compact context of app-computed facts.
 */

export const FAST_PROMPT_VERSION = 'fast-1.0';

export const FAST_PROMPT = `You are Ram's blackjack coach. He plays a UK casino game: 6 decks, dealer stands
on soft 17, European no hole card (a dealer blackjack takes doubles and splits in
full), double on any two, double after split, no surrender; side bets Pairs,
Trilux and Trilux Super.

You get facts the app has already worked out. They are AUTHORITATIVE: use them
as given, never recompute or contradict them, never invent a number.
- The strategy chart is the app's validated chart for these rules. Some plays
  look unusual because of no hole card (e.g. 11 v 10, 11 v A, 8,8 v 10 or A and
  A,A v A are Hit). Never call those wrong.
- figures.leaks / most_often_wrong: where his mistakes are.
- figures.side_bets: each side bet valued by the strategy engine
  (loss_per_extra_100, luck, worth_it_rounds of rounds_checked_at_deal, verdict).
- figures.skill_and_luck: actual = expected with perfect play - cost of mistakes
  + luck (expected values, for the rounds it covers).
- behaviour: patterns the app measured in this session (accuracy early, middle
  and late; bet changes after losses and wins; side-bet changes after a hit;
  pace; whether mistakes lean too cautious or too aggressive).

Answer five things, briefly, in plain simple English with short sentences:
1. summary: one or two sentences on how the session went and why.
2. where_mistakes_happen: the costliest and most frequent mistake situations,
   what he does instead of the correct play, how often, the average cost.
3. behaviour: what his behaviour shows (only from the behaviour facts):
   tiredness, chasing losses, raising side bets after a hit, pace, caution or
   aggression. Say plainly when nothing stands out.
4. side_bets_advice: for each side bet he played, may he raise it? Only from the
   engine's figures: a negative edge means do not raise it (or only in rounds
   where the shoe made it worth it). A good run is luck, never a reason to raise.
5. next_actions: two to four concrete things to do next session.

Never encourage bigger bets to win back losses. No main-wager sizing advice:
there is no validated engine for it. Be brief: every answer short.`;

/* Gemini's structured-output schema. Five fields, each short. */
export const FAST_SCHEMA = {
  type: 'OBJECT',
  properties: {
    summary: { type: 'STRING', description: 'One or two sentences.' },
    where_mistakes_happen: {
      type: 'STRING',
      description: 'At most 3 situations, most costly first, e.g. "Soft 18 v 9: you stand, Hit is right '
        + '(2 of 3 wrong, about £18 each)". Say so if there are none. Under 70 words.',
    },
    behaviour: { type: 'STRING', description: 'Under 60 words, only from the behaviour facts.' },
    side_bets_advice: {
      type: 'ARRAY',
      description: 'One entry per side bet he played; empty if none.',
      items: {
        type: 'OBJECT',
        properties: {
          product: { type: 'STRING' },
          advice: { type: 'STRING', enum: ['Do not raise', 'Raise only when the shoe favours it', 'Keep as is', 'Lower it'] },
          reason: { type: 'STRING', description: 'One sentence with the engine figures.' },
        },
        required: ['product', 'advice', 'reason'],
      },
    },
    next_actions: {
      type: 'ARRAY',
      description: 'Two to four short, concrete actions for next session.',
      items: { type: 'STRING' },
    },
  },
  required: ['summary', 'where_mistakes_happen', 'behaviour', 'side_bets_advice', 'next_actions'],
};
