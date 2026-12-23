/* Ram's BJ Friend — WHAT'S NEW
 *
 * Every deploy used to land silently. Ram would find the main wager buttons
 * showing different numbers, or a figure he had queried quietly corrected, with
 * nothing to say it had happened or why. This says it: once per release, after
 * a deploy, the app tells him it was updated and offers to show what moved.
 *
 * NOTHING HERE TOUCHES THE GAME. No rule, card, wager, figure or result is read
 * or changed. The only thing it asks the engine is whether a hand is in play, so
 * it can keep out of the way until one is not.
 *
 * NO NETWORK. The notes live in this file rather than a JSON file fetched at
 * load, so the panel works signed out, offline, and on a first run with a cold
 * cache — all three of which are ordinary for Ram, who plays on hotel wifi. The
 * cost is that adding a note means editing this file, which is the same work as
 * editing a JSON one.
 *
 * WRITING A NOTE
 * One line per change, in Ram's language. No version numbers in the sentence,
 * no file names, no cause. Add `why` only when it changes what he should think
 * about his own past figures — whether something he has already looked at was
 * wrong. Most changes do not need one.
 *
 * `kind` is one of: fix | change | add.
 */
(function () {
  'use strict';

  /* Newest first. The top entry's `version` is what decides whether anyone is
     shown anything, so a new release means a new entry at the top. */
  var RELEASES = [
    {
      version: '1.4.116',
      date: '23 December 2026',
      items: [
        { kind: 'add', text: 'Hippodrome card: after 30 minutes without a tap it asks "Are you still playing?". Continue Session carries on; End Session keeps an unfinished round under Analysis and opens Analysis. Today\'s rounds stay together either way, so your stop point still counts them.' },
        { kind: 'add', text: 'Analysis: the advice each round gave you is kept on this phone, exactly as it was shown: the latest round at the top, and "View round advice" on every round.' },
      ],
    },
    {
      version: '1.4.115',
      date: '23 December 2026',
      items: [
        { kind: 'fix', text: 'Hippodrome card: Discard round keeps you on Lookup, ready for the next round, even when the Round incomplete pop-up came from tapping Analysis, Chart or Bets.' },
      ],
    },
    {
      version: '1.4.114',
      date: '23 December 2026',
      items: [
        { kind: 'change', text: 'On a phone, the top of the practice game now shows who is signed in, beside the green dot, as a computer already did.' },
      ],
    },
    {
      version: '1.4.113',
      date: '23 December 2026',
      items: [
        { kind: 'add', text: 'Hippodrome card: "Discard round" in the Round incomplete pop-up and under each of your Pending rounds, for a round tapped by mistake. It asks first: the round\'s cards and its side-bet results are removed from Analysis (and your account when signed in), and it cannot be undone.' },
      ],
    },
    {
      version: '1.4.112',
      date: '23 December 2026',
      items: [
        { kind: 'add', text: 'Hippodrome card: if you tap Analysis, Chart, Bets, Clear or Next round in the middle of a round, it asks "Round incomplete" and says what is missing. Complete Now takes you back to it; I\'ll Do It Later keeps the round on this phone under Analysis and starts Lookup afresh.' },
        { kind: 'add', text: 'Analysis: "Pending rounds" at the top, each with Complete round to bring it back with its bets and cards. The number on the Analysis tab counts the round on the table, rounds kept for later, and blackjacks waiting for the dealer\'s second card.' },
      ],
    },
    {
      version: '1.4.111',
      date: '23 December 2026',
      items: [
        { kind: 'add', text: 'Hippodrome card: a small number on the Analysis tab when a blackjack is still waiting for the dealer\'s second card, so you know there is a round to complete. It goes once the round is completed.' },
      ],
    },
    {
      version: '1.4.110',
      date: '23 December 2026',
      items: [
        { kind: 'fix', text: 'Hippodrome card: a blackjack against a 10 or an Ace waits for the dealer\'s second card. Lookup now says "Main bet pending · Enter the dealer\'s second card" and moves to the dealer\'s keys, and Analysis shows the round as Pending instead of a total that leaves your main bet out.' },
        { kind: 'add', text: 'Analysis: a round still waiting for its result says "Round incomplete", with what the side bets made so far. "Complete round" takes you back to it; for an older blackjack, pick the dealer\'s second card there and it is settled (a push if it was an Ace).' },
      ],
    },
    {
      version: '1.4.109',
      date: '23 December 2026',
      items: [
        { kind: 'fix', text: 'Hippodrome card: TriLux three of a kind pays 33 to 1, as the Hippodrome publishes it (it was 30). What you win is counted at 33 to 1 from now on, and TriLux costs about £4.41 of every £100 put on it, not £5.99. Rounds you saved before stay as they were. The practice game still pays 30 to 1.' },
        { kind: 'fix', text: 'The bet advice never tells you to go below a £50 main bet, the lowest on the Bets tab. At £50 after raising straight after a loss it says stay at £50, not go back to £25.' },
      ],
    },
    {
      version: '1.4.108',
      date: '23 December 2026',
      items: [
        { kind: 'add', text: 'Hippodrome card: "Before you deal" at the top of Lookup until your first card of the day: your habit hands from practice (the ones you most often play off the chart, with the chart\'s play), today\'s stop point, and that every round is a new deal. Tap Got it to put it away for the day.' },
        { kind: 'add', text: 'After a losing round, the Quick advisor starts with "Take a breath before the next bet": on the first loss of a session and after three in a row, with your own practice figures when they show you rush after a loss.' },
        { kind: 'add', text: 'Chart tab: your habit hands are ringed. Analysis tab: "Your habits" from your practice games: how often you play off the chart, the hands to remember, how you play after a loss and after a win, and the side bets\' share of your money and of what the table costs you.' },
      ],
    },
    {
      version: '1.4.107',
      date: '23 December 2026',
      items: [
        { kind: 'add', text: 'Hippodrome card: "Beta analytics" is now on for everyone, folded at the end of "Behind the Advice" in the round pop-up: how sure the analysis is about your patterns, each side bet\'s chances, your hands against the odds, your bets against the advised ones, and feedback on each bet. Tell us which parts help.' },
      ],
    },
    {
      version: '1.4.106',
      date: '23 December 2026',
      items: [
        { kind: 'add', text: 'Hippodrome card: the round pop-up has two tabs. "Quick advisor" says what to do next: your result, a note with your mistakes and how many boxes to play, each box with its next-round advice, and the session call. "Behind the Advice" says why: each bet\'s reason, this round\'s details (what was out, your pattern, your limits) and, under "Why this advice?", experimental estimates that have no proven edge and never change the advice.' },
        { kind: 'change', text: 'Side bets: one limit for all of them together. They may cost no more a round than your main bet, and the costliest per £1 is cut first, so TriLux and Super3 are often removed and Pairs is cut to fit.' },
        { kind: 'change', text: 'Hippodrome card, Lookup: "Your bets · Change bets" now sits under the advice. While the call is Take a break or Stop for today, no bet advice is shown.' },
        { kind: 'add', text: 'Practice game: after each round, "Behind the Advice" shows each side bet\'s chance from the cards left in this shoe, for learning only.' },
      ],
    },
    {
      version: '1.4.105',
      date: '22 December 2026',
      items: [
        { kind: 'add', text: 'Hippodrome card: the EV of every play. Under Hit, Stand, Double and Split on Lookup, what each play wins or loses on average at your bet (per £100 if none is set); the card\'s play is highlighted. Tap "EV at £…" for what it means. The round pop-up shows the EV of each decision too, and the card\'s when you went off it.' },
      ],
    },
    {
      version: '1.4.104',
      date: '22 December 2026',
      items: [
        { kind: 'add', text: 'Hippodrome card: a "New shoe" button under your bets. Tap it when the dealer shuffles, and your rounds are grouped by shoe in Analysis (each shoe with its rounds and result). Only the time is kept: nothing about the cards.' },
      ],
    },
    {
      version: '1.4.103',
      date: '22 December 2026',
      items: [
        { kind: 'fix', text: 'Hippodrome card on a tablet: the round pop-up no longer runs past the top and bottom of the screen; its middle scrolls and Next round / Change bets stay at the bottom.' },
      ],
    },
    {
      version: '1.4.102',
      date: '21 December 2026',
      items: [
        { kind: 'add', text: 'Hippodrome card: a clear "Change bets" button. On Lookup your bets sit under the keypad with "Change bets" beside them, and the round pop-up\'s button is now "Change bets" too.' },
        { kind: 'change', text: 'Bet advice: one rule for every side bet. Each is cut to the most that costs, a round, no more than your main bet (for example Pairs £100 → £20 with a £200 main), never below £5. No more "Remove" beside "Reduce"; Remove only for Super3 with no TriLux.' },
      ],
    },
    {
      version: '1.4.101',
      date: '21 December 2026',
      items: [
        { kind: 'change', text: 'Hippodrome card, Lookup: no Next round or Run analysis buttons under the cards any more. The round pop-up has Next round, Clear (or Clear all) starts again, and the analysis runs by itself when a round finishes.' },
      ],
    },
    {
      version: '1.4.100',
      date: '21 December 2026',
      items: [
        { kind: 'change', text: 'Hippodrome card: "Beta analytics" is taken out of the round pop-up for now, while it is still being worked on.' },
      ],
    },
    {
      version: '1.4.99',
      date: '21 December 2026',
      items: [
        { kind: 'add', text: 'Hippodrome card, Beta analytics: signed in, your practice games now count for your play. "How sure the analysis is" shows each hand at the casino and in practice side by side (for example "casino: off 3 of 4 · practice: off 0 of 40: right in practice, it slips at the table"), and the round review\'s pattern line adds what your practice says. Side-bet hands still count the casino only.' },
      ],
    },
    {
      version: '1.4.98',
      date: '21 December 2026',
      items: [
        { kind: 'add', text: 'Hippodrome card, round pop-up: "Beta analytics", folded at the bottom. Figures still being tried out: how sure the analysis is about your patterns, the chances of each side-bet hand, your hands against the odds, your bets against the advised ones, and feedback on each bet. Tell us which help you: those stay, the rest go.' },
      ],
    },
    {
      version: '1.4.97',
      date: '21 December 2026',
      items: [
        { kind: 'change', text: 'Hippodrome card: the "More analysis" button is put away from the round pop-up for now, to keep it short.' },
      ],
    },
    {
      version: '1.4.96',
      date: '20 December 2026',
      items: [
        { kind: 'fix', text: 'Hippodrome card: the round pop-up always fits the screen. Its top and bottom are no longer cut off; the middle scrolls, and Next round and Bets stay at its foot.' },
      ],
    },
    {
      version: '1.4.95',
      date: '20 December 2026',
      items: [
        { kind: 'fix', text: 'Hippodrome card in Table mode: the chart\'s letters (H, S, D, P) are readable again on their coloured cells.' },
      ],
    },
    {
      version: '1.4.94',
      date: '20 December 2026',
      items: [
        { kind: 'change', text: 'Hippodrome card: the round pop-up has no × any more. Next round or Bets move you on; tap outside it to look at the table first.' },
      ],
    },
    {
      version: '1.4.93',
      date: '20 December 2026',
      items: [
        { kind: 'change', text: 'Hippodrome card: going to Bets from the round pop-up now also starts the next round, so when you come back to Lookup the table is clear and ready at your new bets. Undo still brings the last round back; × keeps it on the table.' },
      ],
    },
    {
      version: '1.4.92',
      date: '20 December 2026',
      items: [
        { kind: 'fix', text: 'On a wide screen or tablet, two boxes now share the full width (bets and table) instead of sitting on the left with an empty space on the right.' },
      ],
    },
    {
      version: '1.4.91',
      date: '20 December 2026',
      items: [
        { kind: 'change', text: 'Hippodrome card, round pop-up: each box\'s advice for the next round (Main, Pairs, TriLux, Super3) now sits inside that box\'s panel. The section below gives only the session\'s call (keep playing, take a break or stop) and why.' },
      ],
    },
    {
      version: '1.4.90',
      date: '20 December 2026',
      items: [
        { kind: 'add', text: 'Hippodrome card, More analysis: "Analysis confidence". How many verified hands the analysis stands on (towards a 1,000-hand milestone), and for each pattern it shows (your side-bet hands, your costliest spots) how sure it can be that the pattern is real and not chance: Insufficient, Low, Moderate or High, with what would firm it up. It is about your past hands, not the next round, and it never gives an accuracy percentage.' },
      ],
    },
    {
      version: '1.4.89',
      date: '20 December 2026',
      items: [
        { kind: 'add', text: 'Hippodrome card, round pop-up: your limits (stop point and break) in the review, and a "More analysis" button: the exact chance of each side-bet hand, about how many hands between them, the chance of at least one over the next 50 rounds with your boxes, your own hands against those chances, and what you have out and what it costs at your bets against the advised ones.' },
      ],
    },
    {
      version: '1.4.88',
      date: '20 December 2026',
      items: [
        { kind: 'add', text: 'Hippodrome card, round pop-up: a short review after every round: what you had out (main and side apart), your decisions against the card with how much each mistake costs (small, costly or big), how many boxes to keep, what changed in the advice since the last round and why, and your own pattern from every hand you have entered. It never says to add a box or raise a bet because you are winning.' },
      ],
    },
    {
      version: '1.4.87',
      date: '20 December 2026',
      items: [
        { kind: 'fix', text: 'On a big tablet held upright, the practice game and the Hippodrome card now use their tablet layout at a size that fills the screen, instead of the wide laptop layout with small text. Phones and laptops look the same as before.' },
      ],
    },
    {
      version: '1.4.86',
      date: '20 December 2026',
      items: [
        { kind: 'change', text: 'Hippodrome card: the round-finished pop-up is bigger on a tablet and shows each box in full, as the practice game does: the dealer\'s cards, then each box\'s bets, cards and total, its result in £, every decision against the card, and what each side bet did.' },
      ],
    },
    {
      version: '1.4.85',
      date: '20 December 2026',
      items: [
        { kind: 'fix', text: 'Hippodrome card on a tablet: it fills the screen. Cards, keys, buttons and words are bigger on a tall screen, and in Table mode the dark reaches the bottom of the screen. Phones look the same as before.' },
      ],
    },
    {
      version: '1.4.84',
      date: '20 December 2026',
      items: [
        { kind: 'change', text: 'Under the top bar only the Hippodrome card button shows for now; Use app live, MBS practice and Real sessions are put away.' },
      ],
    },
    {
      version: '1.4.83',
      date: '20 December 2026',
      items: [
        { kind: 'change', text: 'Hippodrome card, Analysis: it now gives you a plan, not a report. Three lines for the next rounds (your bets, the one play to fix, your stop point), the hands to remember with the card\'s play for each, your stop point in £, and a short why. Shorter, quicker, fewer numbers.' },
      ],
    },
    {
      version: '1.4.82',
      date: '20 December 2026',
      items: [
        { kind: 'change', text: 'Hippodrome card: new words for the casino. The tab is now "Analysis", the coach is the "Analysis engine", its button "Run analysis", and its notes are marked "Feedback". The copy buttons no longer name a chat app.' },
      ],
    },
    {
      version: '1.4.81',
      date: '20 December 2026',
      items: [
        { kind: 'change', text: 'Hippodrome card, Bets: the Bet advisor folds to one line (keep playing or not, and each bet\'s advice). Tap "why" for the reasons, the next 50 rounds and your cards; it stays as you leave it.' },
      ],
    },
    {
      version: '1.4.80',
      date: '20 December 2026',
      items: [
        { kind: 'add', text: 'Hippodrome card, Bets: "From your cards", kept apart from the money: your decisions by kind of hand and where they cost most; how often you got the hands each side bet pays on, against what six decks give; and whether the cards you entered look like a real shoe. It shows what happened, never a prediction: past cards do not make any hand likelier.' },
        { kind: 'change', text: 'Each bet\'s advice now also says what its cards did (for Pairs: how many pairs you got against what six decks give), and the AI coach is told the same. The advice itself still comes from what each bet costs and how you play.' },
      ],
    },
    {
      version: '1.4.79',
      date: '20 December 2026',
      items: [
        { kind: 'add', text: 'Hippodrome card: when a round finishes, a pop-up says what you won or lost (each box and the side bets), then the bet advice for the next round (the AI\'s line fills in a few seconds later), with Next round and Bets buttons. × closes it to look at the table.' },
      ],
    },
    {
      version: '1.4.78',
      date: '20 December 2026',
      items: [
        { kind: 'change', text: 'Hippodrome card, Lookup: the AI coach box under the keypad now shows the Bet advisor for the box you are on: keep playing, take a break or stop, and each bet you have on (Maintain, Reduce to £X, Remove), with the AI\'s one-line reason after each round. Tap a bet for the Bets tab.' },
      ],
    },
    {
      version: '1.4.77',
      date: '20 December 2026',
      items: [
        { kind: 'add', text: 'Hippodrome card, Bet advisor: your next 50 rounds played out 2,000 times, at your bets and at the advised ones: what you can expect and the range 8 times in 10 land in.' },
        { kind: 'add', text: 'Bet advisor: after every round the AI adds one plain line per bet and for the session, saying why, in your terms (signed in). The app\'s maths decides the advice; the AI only explains it.' },
        { kind: 'add', text: 'Bet advisor: it now notices when your bets creep up from where you started the session, and when plays off the card pile up in your last 10 rounds.' },
        { kind: 'fix', text: 'Bet advisor: a side bet\'s share is now measured against what your bets cost, so costly mistakes no longer make a side bet look small.' },
      ],
    },
    {
      version: '1.4.76',
      date: '20 December 2026',
      items: [
        { kind: 'change', text: 'Hippodrome card: cards are entered in the order the table deals them. Your first card, then the keypad moves to the Dealer for his face-up card, then back to you for your second card; with several boxes, each box\'s first card, the dealer\'s, then each box\'s second. After that, everything works as before. You can still switch Your cards / Dealer yourself.' },
      ],
    },
    {
      version: '1.4.75',
      date: '20 December 2026',
      items: [
        { kind: 'fix', text: 'Hippodrome card on a tablet or laptop: the header and tabs line up with the page instead of stretching across the whole screen.' },
      ],
    },
    {
      version: '1.4.74',
      date: '20 December 2026',
      items: [
        { kind: 'add', text: 'Hippodrome card, Bets: a Bet advisor at the top, updated after every round. For each bet: maintain, reduce or remove it, with the reason in £ (what it costs a round, its share of the table\'s cost, your results against what was expected); and whether to keep playing, take a break or stop for today (chasing losses, mistakes creeping in, a long session, 20 main bets down). One tap applies its advice. It never says raise a bet.' },
      ],
    },
    {
      version: '1.4.73',
      date: '20 December 2026',
      items: [
        { kind: 'change', text: 'Hippodrome card: the History tab is now called AI analysis.' },
      ],
    },
    {
      version: '1.4.72',
      date: '20 December 2026',
      items: [
        { kind: 'change', text: 'Hippodrome card, Bets: side-bet chips £5, £10, £25, £50, £100, £200, £400 (and £0 for off), in £5s from £5; main wager chips from £50 (£50, £100, £200, £400, £700, £1,500), − / + by £50, and £50 at least.' },
      ],
    },
    {
      version: '1.4.71',
      date: '20 December 2026',
      items: [
        { kind: 'change', text: 'Hippodrome card, Bets: type any side-bet amount in the box, and − / + now move side bets by £5.' },
      ],
    },
    {
      version: '1.4.70',
      date: '20 December 2026',
      items: [
        { kind: 'change', text: 'Hippodrome card: one Next round button when a round is finished, below the cards beside Analyse with AI.' },
      ],
    },
    {
      version: '1.4.69',
      date: '20 December 2026',
      items: [
        { kind: 'add', text: 'Hippodrome card: Table mode (top right). A dark screen, the answer big, and your phone stays awake while the card is open. Tap it again for the normal screen.' },
        { kind: 'add', text: 'Hippodrome card: a card check. More of one card than six decks hold (a seventh 5♦) is a mis-tap: the card says so and marks those cards; fix the suit by tapping the card, or Undo. A round like that is kept but left out of every total and of the AI coach.' },
        { kind: 'add', text: 'Hippodrome card, History: "Checked by the app" shows your result with the main bets only, the side bets only, and without your biggest win, so you can see whether a profit was one lucky round; and how you do against each dealer up-card, with what playing off the card cost.' },
        { kind: 'fix', text: 'Hippodrome card: reloading the page in the middle of a round no longer saves your hand twice.', why: 'A hand on the table when the page reloaded could be counted twice in that session\'s total.' },
      ],
    },
    {
      version: '1.4.68',
      date: '20 December 2026',
      items: [
        { kind: 'change', text: 'The buttons to the other pages (Use app live, MBS practice, Hippodrome card, Real sessions) now sit under the top bar and scroll away with the page; the top bar with your bankroll stays, and is slim again.' },
      ],
    },
    {
      version: '1.4.67',
      date: '20 December 2026',
      items: [
        { kind: 'fix', text: 'Hippodrome card, AI coach: while a new analysis is coming, the previous one is greyed out and says so; then the new one shows with "Latest analysis · time · rounds · updated just now".' },
      ],
    },
    {
      version: '1.4.66',
      date: '20 December 2026',
      items: [
        { kind: 'fix', text: 'Hippodrome card: the table never starts over by itself any more. A new round starts only when you tap Next round (or Clear). A card that does not fit the round now says why ("This round is finished", "Your hand is finished") and changes nothing; after your hand, the keypad moves to the Dealer so his cards land there.' },
      ],
    },
    {
      version: '1.4.65',
      date: '19 December 2026',
      items: [
        { kind: 'change', text: 'Hippodrome card, AI coach: your instructions fold away to one line; tap it to see or change them.' },
      ],
    },
    {
      version: '1.4.64',
      date: '19 December 2026',
      items: [
        { kind: 'add', text: 'Hippodrome card, AI coach: your instructions to the AI are chips, each with a short name. Add your own or tap a suggestion (Side bets verdict, Top mistakes, Short answers, Betting discipline); every analysis follows all of them. Tap a chip to change it, × to remove it.' },
      ],
    },
    {
      version: '1.4.63',
      date: '19 December 2026',
      items: [
        { kind: 'change', text: 'Hippodrome card: the AI coach and the score talk about "this session", not "tonight": you may play by day.' },
      ],
    },
    {
      version: '1.4.62',
      date: '19 December 2026',
      items: [
        { kind: 'change', text: 'Hippodrome card: the row of suits above the keys is gone for now. Tap the card, then pick its suit ("Which 7?"). To fix a card\'s suit, tap it on the table.' },
      ],
    },
    {
      version: '1.4.61',
      date: '19 December 2026',
      items: [
        { kind: 'change', text: 'Hippodrome card: sign in right on the card when the AI coach needs your account. "+ Add a box" sits at the top, above the table. When a round is done, "Analyse with AI" is beside "Next round".' },
      ],
    },
    {
      version: '1.4.60',
      date: '19 December 2026',
      items: [
        { kind: 'fix', text: 'A visit deleted from your account now stays deleted: another phone still holding a copy no longer brings it back, and drops it too.' },
      ],
    },
    {
      version: '1.4.59',
      date: '19 December 2026',
      items: [
        { kind: 'add', text: 'Hippodrome card: a big "Next round" button appears under the result once your hands are finished. The round you just entered stays in History.' },
      ],
    },
    {
      version: '1.4.58',
      date: '19 December 2026',
      items: [
        { kind: 'fix', text: 'Hippodrome card: "Which 4? Tap its suit" no longer crowds the buttons above and below it.' },
      ],
    },
    {
      version: '1.4.57',
      date: '19 December 2026',
      items: [
        { kind: 'change', text: 'Hippodrome card: tap a card first and it asks "Which 7?" with 7♠ 7♥ 7♦ 7♣ to choose from; the card goes on the table only once you pick, already in its colour. Back if you tapped the wrong number; No suit if you do not need one. Tapping the suit first works as before.' },
      ],
    },
    {
      version: '1.4.56',
      date: '19 December 2026',
      items: [
        { kind: 'fix', text: 'Hippodrome card: the cards on the table no longer vanish when the phone reloads the page (after switching apps or locking the screen): the round comes back as it was. When a finished round makes way for a new one, the card says so, and Undo brings the old one back.' },
      ],
    },
    {
      version: '1.4.55',
      date: '19 December 2026',
      items: [
        { kind: 'change', text: 'Hippodrome card: tapped the card before saying you doubled or split? Tap Double or Split afterwards and the card records it right. When Double or Split cannot apply, it now says why.' },
      ],
    },
    {
      version: '1.4.54',
      date: '19 December 2026',
      items: [
        { kind: 'change', text: 'Hippodrome card, Bets: the side bets\' quick amounts (£0, £100, £200, £400) are full-size buttons on their own line, like the main wager\'s.' },
      ],
    },
    {
      version: '1.4.53',
      date: '19 December 2026',
      items: [
        { kind: 'change', text: 'Hippodrome card, AI coach: "Tell the AI what kind of analysis you want". What you write is saved as your instruction, and the AI follows it in every analysis from then on.' },
      ],
    },
    {
      version: '1.4.52',
      date: '19 December 2026',
      items: [
        { kind: 'change', text: 'Hippodrome card: your box is on the left and the dealer on the right, the same order as the bigger Box / Dealer switch; Undo and Clear are under the keys. History shows the date and time of every round.' },
      ],
    },
    {
      version: '1.4.51',
      date: '19 December 2026',
      items: [
        { kind: 'change', text: 'The Hippodrome card\'s AI coach now thinks like a strategist: it shows where your money goes (what your side bets, your mistakes and the house edge each cost you over time, in pounds), prices every mistake, and judges your side bets by what they cost, not by whether they won or lost tonight.' },
      ],
    },
    {
      version: '1.4.50',
      date: '19 December 2026',
      items: [
        { kind: 'add', text: 'Hippodrome card: a History tab with every night and every round, card by card, as in the practice game: the dealer\'s cards, your hands, each decision against the card (✓ or ✗), your side bets and the money. Copy all of it, or the rounds you tick, to paste into ChatGPT.' },
        { kind: 'add', text: 'An AI coach on the Hippodrome card: after every round you finish it looks at the night and says whether to lower or stop your side bets, where your mistakes are, and what to do next (a line under Tonight; the full answers on History). "Analyse with AI" asks it any time, and you can tell it what you want from it.' },
      ],
    },
    {
      version: '1.4.49',
      date: '19 December 2026',
      items: [
        { kind: 'change', text: 'Hippodrome card: "Tonight" now adds itself up from the hands you enter, in pounds with your bets (side bets too), and updates after every hand. Nothing to type. It also goes into the visit, so Real sessions and Analyse have it; a result you type yourself on Real sessions is kept as yours.' },
      ],
    },
    {
      version: '1.4.48',
      date: '19 December 2026',
      items: [
        { kind: 'add', text: 'Hippodrome card: each box button has a × to remove that box. Undo brings it back.' },
      ],
    },
    {
      version: '1.4.47',
      date: '19 December 2026',
      items: [
        { kind: 'change', text: 'The long help text at the bottom of the Hippodrome card is gone.' },
      ],
    },
    {
      version: '1.4.46',
      date: '19 December 2026',
      items: [
        { kind: 'change', text: 'Hippodrome card: tap the card first and it now asks for the suit straight away ("Suit of the 7?"). To fix a suit later, tap that card on the table, then the right suit. Picking the suit first still works too.' },
      ],
    },
    {
      version: '1.4.45',
      date: '19 December 2026',
      items: [
        { kind: 'add', text: 'Hippodrome card: the "Bets" tab (was "Side bets") has the same bet panel as the practice game, box by box: main wager and Pairs, TriLux, Super3, remembered automatically. As soon as the cards that settle a side bet are in, the card says what it won or lost in pounds, e.g. "Pairs £200 · Colour pair · won £2,000". With the main wager set, won and lost for each box read in pounds too.' },
      ],
    },
    {
      version: '1.4.44',
      date: '19 December 2026',
      items: [
        { kind: 'fix', text: 'The suit buttons are back on the Hippodrome card, always: tap the suit, then the card. They had disappeared when no side bets were chosen.' },
      ],
    },
    {
      version: '1.4.43',
      date: '19 December 2026',
      items: [
        { kind: 'add', text: 'Hippodrome card: on the Side bets tab, tap the side bets you play (Pairs, TriLux, Super3); the card remembers. Then it asks for suits and shows, under the answer, what each one won or lost. If you play none, it asks for no suits at all.' },
        { kind: 'change', text: 'The Side bets tab explains each bet in plain words, with example cards. The "Double allowed" and "Split allowed" boxes are gone: both are simply allowed.' },
      ],
    },
    {
      version: '1.4.42',
      date: '19 December 2026',
      items: [
        { kind: 'change', text: 'The Hippodrome card has three tabs now: Lookup, Chart and Side bets. The Rules tab is gone.' },
      ],
    },
    {
      version: '1.4.41',
      date: '19 December 2026',
      items: [
        { kind: 'change', text: 'The Hippodrome card fits on one phone screen: one keypad instead of two, with a switch between "Your cards" and "Dealer" that moves by itself as the round goes (after your two cards to the dealer, after his card back to you, box by box, then to the dealer for his draws).' },
        { kind: 'change', text: 'The keys are cards now. For side bets, tap the suit first: the keys turn into the cards of that suit (A♥ to K♥), and you tap the one you were dealt.' },
      ],
    },
    {
      version: '1.4.40',
      date: '19 December 2026',
      items: [
        { kind: 'change', text: 'Cards on the Hippodrome card now look like the practice game\'s: rank and suit in the corner, the suit large in the middle, in red or black.' },
      ],
    },
    {
      version: '1.4.39',
      date: '19 December 2026',
      items: [
        { kind: 'add', text: 'The Hippodrome card now takes suits: tap a card, then its suit (♠ ♥ ♦ ♣), and it shows in red or black. With your two cards\' suits it tells you what Pairs paid; add the dealer\'s suit and it tells you TriLux and Super3 too, settled exactly as in the practice game. Suits are optional: if you play no side bets, skip them.' },
        { kind: 'change', text: 'J, Q and K now have their own keys on the Hippodrome card. For the play they count as 10; for the side bets they are their own rank (a K and a Q are not a pair).' },
      ],
    },
    {
      version: '1.4.38',
      date: '19 December 2026',
      items: [
        { kind: 'change', text: 'On the Hippodrome card you can now add how the night went right there: tap "Tonight\'s total", choose Won or Lost, type the amount in pounds and Save. It goes into the same visit as the hands you saved, so Real sessions and the analysis see it too.' },
      ],
    },
    {
      version: '1.4.37',
      date: '19 December 2026',
      items: [
        { kind: 'change', text: 'On the Hippodrome card the two keypads are easier to tell apart: your cards in a green panel, the dealer\'s in a gold one, each with a big title.' },
      ],
    },
    {
      version: '1.4.36',
      date: '19 December 2026',
      items: [
        { kind: 'add', text: 'The Hippodrome card now tells you won, lost or push for every hand and every box, once the dealer\'s cards are in: a double counts as two bets and a blackjack pays 1½. With more than one box (or a split) it adds up the round. A dealer blackjack takes doubles and splits too, as at the Hippodrome. If you did not tap Stand, the card knows you stood once the dealer draws.' },
      ],
    },
    {
      version: '1.4.35',
      date: '19 December 2026',
      items: [
        { kind: 'add', text: 'The Hippodrome card now asks what you did, under its answer: Hit, Stand, Double or Split. Took a card? Just tap it: that counts as a hit. Doubled: tap Double, then the one card you got. Split: tap Split and play each hand in turn. When the hand is over it says whether you played it as the card said, and "Analyse" names the spots where you did not.' },
        { kind: 'change', text: 'One Undo button on the Hippodrome card takes back your last tap, whatever it was (a card, the dealer\'s card, or what you did).' },
      ],
    },
    {
      version: '1.4.34',
      date: '19 December 2026',
      items: [
        { kind: 'add', text: 'On the Hippodrome card the dealer\'s cards now build up one after another, like yours: tap his face-up card, then each card he draws, during the round or straight after it. The plays still go by his face-up card (it is marked), and the card shows his total or bust. Once he has finished, his next card starts the next round. Undo takes back a wrong dealer card.' },
      ],
    },
    {
      version: '1.4.33',
      date: '19 December 2026',
      items: [
        { kind: 'add', text: 'The Hippodrome card handles more than one box: tap "+ Add a box" (up to seven). Tap the dealer\'s card once and it counts for every box; tap a box, then its cards, and each box shows its own play. Every hand is saved with its box number, and the card remembers how many boxes you play.' },
      ],
    },
    {
      version: '1.4.32',
      date: '18 December 2026',
      items: [
        { kind: 'add', text: 'The Hippodrome card now saves every hand you look up to today\'s Hippodrome visit. Afterwards, open Real sessions and add how much you won or lost; the analysis then sees which hands you had to check at the table and whether they are the same ones you get wrong in practice.' },
      ],
    },
    {
      version: '1.4.31',
      date: '18 December 2026',
      items: [
        { kind: 'change', text: 'Real sessions is simpler: tap Won or Lost, type the amount, Save. The casino is the one you used last and the date is today. Hours, a note and hands you remember are optional, under "Add details".' },
      ],
    },
    {
      version: '1.4.30',
      date: '18 December 2026',
      items: [
        { kind: 'add', text: 'Real sessions (button at the top): after a casino visit, log the cash in and out, the hours, your bets and the hands you remember. Each hand is checked against that casino\'s chart (Hippodrome or MBS) as you enter it. It works without a signal and is kept apart from your practice figures.' },
        { kind: 'add', text: '"Analyse every session" now also reads your casino visits and compares you at the casino with you in practice: whether the same mistakes carry over, and what to practise before the next visit.' },
      ],
    },
    {
      version: '1.4.29',
      date: '18 December 2026',
      items: [
        { kind: 'add', text: 'Hippodrome card (button at the top): your pocket reference for London. Tap your cards and the dealer\'s card to see the play, with the full chart, the side-bet paytables and what each costs per £100, and the rules to check at the table. It uses the same chart as this game, can be installed on your phone and works without a signal.' },
      ],
    },
    {
      version: '1.4.28',
      date: '17 December 2026',
      items: [
        { kind: 'change', text: 'The app now updates itself. When a new version is out it reloads on its own the next time you come back to it, between rounds and never in the middle of a hand, after saving your play. You no longer need to refresh.' },
      ],
    },
    {
      version: '1.4.27',
      date: '17 December 2026',
      items: [
        { kind: 'change', text: '"Submit to ChatGPT" answers at once: it says "Sent" as soon as your play is ready, saves it to GitHub behind that in a few seconds, then says "On GitHub at …" — or plainly if it could not.' },
      ],
    },
    {
      version: '1.4.26',
      date: '17 December 2026',
      items: [
        { kind: 'add', text: 'MBS practice: a separate page for Marina Bay Sands rules (button at the top). 8 decks, dealer stands on soft 17, early surrender except against an Ace, and a dealer blackjack takes only your original bet. Graded against your MBS card.' },
        { kind: 'add', text: 'It has a quick drill (one hand at a time, by hard, soft, pairs, surrender, what is different at MBS, and your missed hands), a full table with one to three boxes, Pair and Lucky 8 at MBS pays, the MBS chart, and your stats.' },
        { kind: 'add', text: 'MBS practice can be installed on your phone and works without a signal. This game, its chart and your history here are unchanged.' },
      ],
    },
    {
      version: '1.4.25',
      date: '17 December 2026',
      items: [
        { kind: 'change', text: '"Analyse with Gemini" is faster again: about 2 seconds for the analysis and for each follow-up question. If Gemini is ever slow or busy, a second model is asked at the same time and the first good answer is shown.' },
        { kind: 'change', text: 'The analysis now always says when you raised your main bet after a loss, or a side bet straight after it hit, and how many times.' },
      ],
    },
    {
      version: '1.4.24',
      date: '17 December 2026',
      items: [
        { kind: 'change', text: '"Analyse with Gemini" now answers in seconds instead of half a minute, and keeps to what matters: where your mistakes are, what your play shows about you (tiredness late on, raising after a loss, raising a side bet after it hits), whether to raise your side bets, and what to do next time.' },
        { kind: 'add', text: 'Where you are making mistakes: the session report now lists the situations that cost you most, such as "Soft 18 v 9: Stand instead of Hit, 2 of 3 wrong", and the ones you get wrong most often. Gemini answers the same question at the top of every analysis.' },
        { kind: 'add', text: 'Can you raise your side bets? For each side bet the report now says what every extra £100 loses on average, how your result compares with what was expected, and in how many rounds the cards left in the shoe made it worth betting. Gemini and ChatGPT give their answer from these same figures.' },
      ],
    },
    {
      version: '1.4.23',
      date: '17 December 2026',
      items: [
        { kind: 'add', text: 'Live table: under each hand there is now "I doubled" and "I split". The camera cannot tell a double from a hit, so tap it when you do: the move is then graded, and a doubled hand counts at twice the stake. A tap just after the card lands still counts; tap again to undo.' },
      ],
    },
    {
      version: '1.4.22',
      date: '17 December 2026',
      items: [
        { kind: 'change', text: 'Accuracy, and the correct and mistake counts, now update when each round finishes, not after every move, so a mistake is not given away in the middle of a hand. Every decision is still graded the same. To see them after every move again, choose "Show accuracy: After each move" in Round setup.' },
        { kind: 'add', text: 'Each new shoe\'s card order is now saved with your play, so any round can be replayed later to see what a different decision would have drawn.' },
      ],
    },
    {
      version: '1.4.21',
      date: '17 December 2026',
      items: [
        { kind: 'add', text: 'Above your session report you can choose what the checked figures cover: this round, this shoe, this session, or every session you have played (every session needs you signed in).' },
        { kind: 'add', text: 'Ask Gemini about its analysis: type a question under it, such as "Which mistake cost me the most?", and it answers from your session.' },
        { kind: 'add', text: '"Analyse every session", in the Gemini panel, reviews all your sessions together: how you are trending, which habits persist, and what drives your overall result.' },
      ],
    },
    {
      version: '1.4.20',
      date: '17 December 2026',
      items: [
        { kind: 'add', text: 'Your session report now ends with figures the app checks itself: whether the money adds up, round by round; your largest first bet, your largest single hand after doubles and splits, and the most you had out in one round; and for each side bet, what you staked, got back and netted.' },
        { kind: 'add', text: 'Skill and luck: the report shows what perfect play would have expected, what your mistakes cost on average, and how much of the result was luck. It counts from the rounds you play from now on.' },
        { kind: 'change', text: 'Gemini and ChatGPT now get the same figures, worked out by the app, instead of estimating them.' },
      ],
    },
    {
      version: '1.4.19',
      date: '16 December 2026',
      items: [
        { kind: 'fix', text: 'Play while signed out, or with no signal, is now saved to your account as soon as you sign in or the signal comes back. Before, those rounds stayed only on the phone until you played another round signed in, and the last rounds of a session could be left behind.' },
        { kind: 'fix', text: '"Analyse with Gemini" now uses Google\'s newer AI model. Google retired the one it used in October, so the button may have shown an error since then.' },
      ],
    },
    {
      version: '1.4.18',
      date: '12 December 2026',
      items: [
        { kind: 'change', text: 'Live table: a better card reader. It reads more of the practice game\'s cards and more real cards, and names fewer cards wrongly. The first time, the page downloads it again (about 60 MB).' },
      ],
    },
    {
      version: '1.4.17',
      date: '11 December 2026',
      items: [
        { kind: 'fix', text: 'Live table: filming the practice game, the camera now reads the cards and tells you the move every round. Before, it read few of the drawn cards, mixed up the two boxes and mostly said nothing.' },
        { kind: 'add', text: 'Live table: the camera finds the dealer\'s card and your boxes by itself, on a real table or on the practice screen. No more dragging the zones into place (the "Auto zones" button turns it off).' },
        { kind: 'change', text: 'Live table: a better card reader, taught on the practice game\'s cards. The first time, the page downloads it again (about 60 MB).' },
      ],
    },
    {
      version: '1.4.16',
      date: '11 December 2026',
      items: [
        { kind: 'fix', text: 'Live table: the "Start camera" button no longer stays on top of the picture once the camera is reading.' },
      ],
    },
    {
      version: '1.4.15',
      date: '11 December 2026',
      items: [
        {
          kind: 'fix',
          text: 'Live table: the moves (and the voice) stopped after the first round when the '
              + 'next round was dealt straight over the last without the table being cleared, '
              + 'as when filming the practice game. Each round is now its own, so you get the '
              + 'move for every hand, every round.',
        },
      ],
    },
    {
      version: '1.4.14',
      date: '11 December 2026',
      items: [
        {
          kind: 'change',
          text: 'Live table: the move for each box is now big at the top of the screen, in the '
              + 'colours of your ready reckoner (hit brown, stand green, double blue, split '
              + 'purple), and stays there as you scroll. It shows on the camera phone too.',
        },
        {
          kind: 'add',
          text: 'Live table: turn on Voice and each move is said out loud ("Box 1, Hit"). '
              + 'On a laptop, Pop out puts the move in a small window that stays on top of '
              + 'the game you are playing.',
        },
      ],
    },
    {
      version: '1.4.12',
      date: '4 December 2026',
      items: [
        {
          kind: 'add',
          text: 'Live table on two devices: one phone films the table and sends the cards to '
              + 'another screen, which shows what to do. Choose "Camera only" on one and '
              + '"Screen only" on the other, and type in the code.',
        },
        {
          kind: 'add',
          text: 'The live table now keeps score, like practice: it reads from the cards whether '
              + 'you hit or stood, marks each move against the best play, and shows your right '
              + 'moves, mistakes, results and a report you can copy.',
          why: 'Doubles and splits are still advised but not marked yet: from the cards alone a '
             + 'double looks the same as a hit followed by a stand.',
        },
      ],
    },
    {
      version: '1.4.11',
      date: '3 December 2026',
      items: [
        {
          kind: 'add',
          text: 'New: "Use app live", top right. Point the phone\'s camera down at a real '
              + 'table and it reads the cards, keeps the count, and tells you the best play, '
              + 'what to bet and whether a side bet is worth it.',
          why: 'It is a first version. Check the cards it shows it has read, and tap any '
             + 'card to fix it. Nothing you do there goes into your practice figures.',
        },
      ],
    },
    {
      version: '1.4.10',
      date: '3 December 2026',
      items: [
        {
          kind: 'change',
          text: 'If the page reloads in the middle of a round, that round now comes back '
              + 'exactly as you left it — same cards, same stakes, same moves — instead '
              + 'of being dealt again.',
        },
        {
          kind: 'fix',
          text: 'Accuracy never shows 100% unless every decision was right. '
              + '2,661 out of 2,662 now reads 99.96%.',
        },
      ],
    },
    {
      version: '1.4.9',
      date: '27 October 2026',
      items: [
        {
          kind: 'fix',
          text: 'Your play is saved reliably again, however long the session runs.',
          why: 'On 26 October your phone ran out of storage after round 1609 and '
             + 'stopped saving without saying so — which is why refreshing took you '
             + 'back there, twice. The rounds played after 1609 in that session '
             + 'could not be recovered.',
        },
        {
          kind: 'add',
          text: 'If your play is ever not being saved, a bar across the top of the '
              + 'screen now says so, and what to do.',
        },
        {
          kind: 'change',
          text: 'Reloading now picks up your latest saved game, even when this '
              + "phone's own copy is older.",
        },
      ],
    },
    {
      version: '1.4.8',
      date: '23 October 2026',
      items: [
        {
          kind: 'fix',
          text: 'The dealer no longer takes a card when every hand already has '
              + "blackjack and the dealer can't make one.",
          why: 'You spotted this one. It was burning a card a real table would '
             + 'never use, about 1 round in 108. Your payouts were always correct.',
        },
      ],
    },
    {
      version: '1.4.7',
      date: '15 October 2026',
      items: [
        { kind: 'change', text: 'Main bet buttons are now £400, £700 and £1,500.' },
        { kind: 'fix', text: 'Sending a session to ChatGPT takes about 2 seconds instead of 36.' },
        { kind: 'fix', text: 'The shoe archive is filling in again after being stuck since September.' },
        {
          kind: 'fix',
          text: 'Your side-bet and shoe figures no longer lag behind the summary.',
          why: 'For a few hours on 15 October the files disagreed with each other, '
             + 'so a side-bet question asked then may have missed your newest rounds.',
        },
      ],
    },
    {
      version: '1.4.4',
      date: '5 October 2026',
      items: [
        { kind: 'add', text: 'Your session is sent automatically when a shoe finishes.' },
        { kind: 'change', text: 'Side bet buttons now go up to £400.' },
        {
          kind: 'fix',
          text: 'Bankroll top-ups are no longer counted as winnings.',
          why: 'Your profit figure was overstated before this.',
        },
      ],
    },
  ];

  var SEEN_KEY = 'bjfWhatsNewSeen';
  var LABEL = { fix: 'Fixed', change: 'Changed', add: 'Added' };
  var CLASS = { fix: 'fix', change: 'chg', add: 'new' };

  /* localStorage throws outright in some private-browsing modes rather than
     returning null, and a release note is never worth taking the app down. */
  function readSeen() {
    try { return window.localStorage.getItem(SEEN_KEY); } catch (e) { return null; }
  }
  function writeSeen(v) {
    try { window.localStorage.setItem(SEEN_KEY, v); } catch (e) { /* nothing to do */ }
  }

  /** The releases newer than what he has already acknowledged. */
  function unseenReleases() {
    var seen = readSeen();
    if (!seen) return RELEASES.slice();          // first run: show the recent history
    var at = RELEASES.findIndex(function (r) { return r.version === seen; });
    return at < 0 ? RELEASES.slice() : RELEASES.slice(0, at);
  }

  /* Mid-hand is the wrong moment. 'player' and 'dealer' mean cards are on the
     table; 'ready' and 'complete' mean they are not. Reaching `state` as a bare
     global is how every other file here talks to the engine — index.html is a
     classic script, so its top-level bindings are in the shared global scope
     even though window.state is undefined. */
  function midHand() {
    try {
      if (typeof state === 'undefined' || !state) return false;
      return state.phase === 'player' || state.phase === 'dealer';
    } catch (e) { return false; }
  }

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function styles() {
    if (document.getElementById('bjfWhatsNewCss')) return;
    var css = document.createElement('style');
    css.id = 'bjfWhatsNewCss';
    css.textContent = [
      /* The app's own tokens are already on :root, so this inherits the table's
         palette rather than restating it and drifting from it later. */
      '.bjf-wn-pop{position:fixed;left:12px;right:12px;bottom:12px;z-index:9000;',
      '  max-width:420px;margin:0 auto;background:var(--panel,#fff);',
      '  border:1px solid var(--border,#d7dfda);border-radius:13px;',
      '  box-shadow:0 14px 34px -8px rgba(11,34,24,.45);padding:14px 15px 13px;',
      '  display:grid;gap:11px;font-family:Inter,system-ui,-apple-system,sans-serif;',
      '  color:var(--text,#16221c);transform:translateY(16px);opacity:0;',
      '  transition:transform .26s cubic-bezier(.22,.8,.3,1),opacity .2s ease}',
      '.bjf-wn-pop.is-in{transform:translateY(0);opacity:1}',
      '.bjf-wn-pop .t{display:flex;align-items:center;gap:8px;font-size:15px;',
      '  font-weight:600;letter-spacing:-.01em}',
      '.bjf-wn-pop .t svg{width:17px;height:17px;flex:none;color:var(--green,#0b5d3b)}',
      '.bjf-wn-pop .s{margin:0;font-size:12.5px;color:var(--muted,#64736b);line-height:1.45}',
      '.bjf-wn-pop .r{display:flex;gap:8px}',
      '.bjf-wn-pop button{font:inherit;font-size:13.5px;font-weight:600;cursor:pointer;',
      '  padding:10px 12px;border-radius:9px}',
      '.bjf-wn-pop .go{flex:1;border:0;background:var(--green,#0b5d3b);color:#fff}',
      '.bjf-wn-pop .later{border:1px solid var(--border,#d7dfda);background:transparent;',
      '  color:var(--muted,#64736b)}',

      '.bjf-wn-scrim{position:fixed;inset:0;z-index:9001;background:rgba(11,34,24,.42);',
      '  opacity:0;transition:opacity .22s ease}',
      '.bjf-wn-scrim.is-in{opacity:1}',

      '.bjf-wn-sheet{position:fixed;left:0;right:0;bottom:0;z-index:9002;',
      '  background:var(--panel,#fff);border-top:1px solid var(--border,#d7dfda);',
      '  border-radius:14px 14px 0 0;max-height:84vh;display:flex;flex-direction:column;',
      '  font-family:Inter,system-ui,-apple-system,sans-serif;color:var(--text,#16221c);',
      '  transform:translateY(102%);transition:transform .3s cubic-bezier(.22,.8,.3,1);',
      '  max-width:560px;margin:0 auto}',
      '.bjf-wn-sheet.is-in{transform:translateY(0)}',
      '.bjf-wn-sheet .grab{width:34px;height:4px;border-radius:99px;flex:none;',
      '  background:var(--border,#d7dfda);margin:9px auto 3px}',
      '.bjf-wn-sheet header{padding:7px 17px 11px;flex:none}',
      '.bjf-wn-sheet h2{font-family:Georgia,serif;font-weight:400;font-size:19px;',
      '  margin:0 0 3px;letter-spacing:-.01em}',
      '.bjf-wn-sheet .sub{margin:0;color:var(--muted,#64736b);font-size:12px}',
      '.bjf-wn-sheet .body{overflow:auto;padding:0 17px 7px;flex:1;-webkit-overflow-scrolling:touch}',
      '.bjf-wn-rel + .bjf-wn-rel{margin-top:17px;padding-top:15px;',
      '  border-top:1px solid var(--border,#d7dfda)}',
      '.bjf-wn-rel h3{font-size:11px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;',
      '  color:var(--muted,#64736b);margin:0 0 9px;display:flex;align-items:baseline;gap:7px}',
      '.bjf-wn-rel h3 .v{color:var(--green,#0b5d3b);letter-spacing:.04em}',
      '.bjf-wn-rel.latest h3 .v:after{content:"NEW";margin-left:6px;font-size:9px;',
      '  background:var(--green,#0b5d3b);color:#fff;padding:2px 5px;border-radius:4px;',
      '  letter-spacing:.07em;vertical-align:1px}',
      '.bjf-wn-items{list-style:none;margin:0;padding:0;display:grid;gap:10px}',
      /* A fixed tag column, not auto: "CHANGED" is wider than "FIXED", and an
         auto column sizes per row, so every line of text started at a slightly
         different place down the list. */
      '.bjf-wn-items li{display:grid;grid-template-columns:74px minmax(0,1fr);gap:9px;',
      '  align-items:start}',
      '.bjf-wn-tag{justify-self:start}',
      '.bjf-wn-items p{margin:0;font-size:13.5px;line-height:1.5}',
      '.bjf-wn-items .why{display:block;color:var(--muted,#64736b);font-size:12px;margin-top:2px}',
      '.bjf-wn-tag{font-size:9.5px;font-weight:700;letter-spacing:.05em;text-transform:uppercase;',
      '  padding:3px 7px;border-radius:5px;white-space:nowrap;margin-top:1px}',
      '.bjf-wn-tag.fix{background:#e6f0ea;color:#0b5d3b}',
      '.bjf-wn-tag.new{background:#e8eef6;color:#1f4a7a}',
      '.bjf-wn-tag.chg{background:#f4efe2;color:#7a5a1f}',
      '.bjf-wn-sheet footer{padding:11px 17px 15px;flex:none;',
      '  border-top:1px solid var(--border,#d7dfda)}',
      '.bjf-wn-sheet .got{width:100%;font:inherit;font-size:14px;font-weight:600;',
      '  cursor:pointer;padding:11px;border-radius:10px;border:0;',
      '  background:var(--green,#0b5d3b);color:#fff}',
      '@media (prefers-reduced-motion: reduce){',
      '  .bjf-wn-pop,.bjf-wn-sheet,.bjf-wn-scrim{transition:none}}',
    ].join('');
    document.head.appendChild(css);
  }

  var popup = null, scrim = null, sheet = null;

  function dismiss() {
    writeSeen(RELEASES[0].version);
    [popup, sheet, scrim].forEach(function (n) {
      if (!n) return;
      n.classList.remove('is-in');
      window.setTimeout(function () { if (n.parentNode) n.parentNode.removeChild(n); }, 320);
    });
    popup = scrim = sheet = null;
  }

  function openSheet(releases) {
    if (popup) {
      popup.classList.remove('is-in');
      window.setTimeout(function () {
        if (popup && popup.parentNode) popup.parentNode.removeChild(popup);
        popup = null;
      }, 280);
    }

    scrim = el('div', 'bjf-wn-scrim');
    scrim.addEventListener('click', dismiss);

    sheet = el('div', 'bjf-wn-sheet');
    sheet.setAttribute('role', 'dialog');
    sheet.setAttribute('aria-label', "What's new");
    sheet.appendChild(el('div', 'grab'));

    var head = document.createElement('header');
    head.appendChild(el('h2', null, "What's new"));
    var n = releases.reduce(function (a, r) { return a + r.items.length; }, 0);
    head.appendChild(el('p', 'sub',
      n === 1 ? 'One update since you last played'
              : n + ' updates since you last played'));
    sheet.appendChild(head);

    var body = el('div', 'body');
    releases.forEach(function (rel, i) {
      var sec = el('section', 'bjf-wn-rel' + (i === 0 ? ' latest' : ''));
      var h3 = document.createElement('h3');
      h3.appendChild(el('span', 'v', 'v' + rel.version));
      h3.appendChild(el('span', null, rel.date));
      sec.appendChild(h3);

      var ul = el('ul', 'bjf-wn-items');
      rel.items.forEach(function (item) {
        var li = document.createElement('li');
        li.appendChild(el('span', 'bjf-wn-tag ' + (CLASS[item.kind] || 'fix'),
                          LABEL[item.kind] || 'Fixed'));
        var p = el('p', null, item.text);
        if (item.why) p.appendChild(el('span', 'why', item.why));
        li.appendChild(p);
        ul.appendChild(li);
      });
      sec.appendChild(ul);
      body.appendChild(sec);
    });
    sheet.appendChild(body);

    var foot = document.createElement('footer');
    var got = el('button', 'got', 'Got it');
    got.type = 'button';
    got.addEventListener('click', dismiss);
    foot.appendChild(got);
    sheet.appendChild(foot);

    document.body.appendChild(scrim);
    document.body.appendChild(sheet);
    // One frame, so the browser has a start state to animate away from.
    window.requestAnimationFrame(function () {
      scrim.classList.add('is-in');
      sheet.classList.add('is-in');
    });
    got.focus();
  }

  function showPopup(releases) {
    styles();
    var count = releases.reduce(function (a, r) { return a + r.items.length; }, 0);

    popup = el('div', 'bjf-wn-pop');
    popup.setAttribute('role', 'dialog');
    popup.setAttribute('aria-label', 'Application updated');

    var t = el('div', 't');
    t.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"'
                + ' stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
                + '<path d="M12 2v14"></path><path d="m6 10 6 6 6-6"></path>'
                + '<path d="M3 20h18"></path></svg>';
    t.appendChild(document.createTextNode('Application updated'));
    popup.appendChild(t);

    popup.appendChild(el('p', 's', 'Version ' + RELEASES[0].version + ' · '
      + (count === 1 ? 'one change' : count + ' changes') + ' since you last played.'));

    var row = el('div', 'r');
    var go = el('button', 'go', 'Show updates');
    go.type = 'button';
    go.addEventListener('click', function () { openSheet(releases); });
    var later = el('button', 'later', 'Later');
    later.type = 'button';
    later.addEventListener('click', dismiss);
    row.appendChild(go);
    row.appendChild(later);
    popup.appendChild(row);

    document.body.appendChild(popup);
    window.requestAnimationFrame(function () { popup.classList.add('is-in'); });
  }

  /* Wait for a gap between hands. If he is mid-round when the app loads, the
     card would sit over his cards at the one moment he needs them, so it holds
     until the round settles. It gives up after two minutes rather than firing
     at some unrelated later moment — the next load will offer it again. */
  function whenFree(fn) {
    if (!midHand()) { fn(); return; }
    var waited = 0;
    var timer = window.setInterval(function () {
      waited += 1000;
      if (!midHand()) { window.clearInterval(timer); fn(); }
      else if (waited >= 120000) window.clearInterval(timer);
    }, 1000);
  }

  function boot() {
    try {
      if (!RELEASES.length) return;
      var pending = unseenReleases();
      if (!pending.length) return;                       // already up to date
      styles();
      // A beat after load, so it arrives after the table has drawn rather than
      // competing with it.
      window.setTimeout(function () { whenFree(function () { showPopup(pending); }); }, 1200);
    } catch (e) { /* a release note must never be why the app fails to start */ }
  }

  /* Lets the notes be reopened deliberately — from the console today, and from
     a menu item if one is ever wanted. Reading them this way does not mark them
     seen, so an accidental open does not silence the next release. */
  window.bjfShowWhatsNew = function () {
    styles();
    openSheet(RELEASES.slice());
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
}());
