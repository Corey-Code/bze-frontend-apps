import type {Dao} from '@bze/bze-ui-kit';
import {secondsOf} from '../dao-rules';
import {formatDuration, formatRatio} from '../format';

/** "1-day vote", "12-hour vote" for a whole number of days or hours; null otherwise. */
const lengthWords = (seconds: number | null): string | null => {
    if (seconds === null || seconds <= 0) return null;
    if (seconds % 86400 === 0) return `${seconds / 86400}-day vote`;
    if (seconds % 3600 === 0) return `${seconds / 3600}-hour vote`;
    return null;
};

/**
 * The words under the expedited switch, in the DAO's own numbers: `full` on a desktop, `short` on a phone.
 * A stakers' DAO cannot settle early during its first `min_expedite_delay`, so an expedited vote that ends before
 * it never settles early (the normal bars decide it when it ends); a member list has no such delay. An expedited
 * period as long as the voting period is not called a shorter vote.
 */
export function expeditedExplanation(dao: Pick<Dao, 'type' | 'config'>, minExpediteDelay: string): {full: string; short: string} {
    const c = dao.config;
    const seconds = secondsOf(c.expedited_period);
    const voting = secondsOf(c.voting_period);
    const period = seconds === null ? 'the expedited period' : formatDuration(seconds);
    const stake = dao.type === 'DAO_TYPE_STAKE';
    const delay = secondsOf(minExpediteDelay);
    const notShorter = seconds !== null && voting !== null && seconds >= voting;
    const lead = notShorter ? `Vote (${period}, as long as a normal vote)` : `Shorter vote (${period})`;
    const words = lengthWords(seconds);

    if (stake && seconds !== null && delay !== null && seconds < delay) {
        return {
            full: `${lead}. It ends before a stakers' DAO can settle it early (at the earliest ${formatDuration(delay)} after submission), so the normal turnout and yes share decide it.`,
            short: words ? `${words}.` : `${notShorter ? 'Vote' : 'Shorter vote'} (${period}).`,
        };
    }

    const earliest = stake ? `, at the earliest ${delay === null ? 'the minimum expedite delay' : formatDuration(delay)} after submission,` : '';
    const power = stake ? 'all voting power' : 'all members';
    const voted = stake ? 'has voted' : 'have voted';
    return {
        full: `${lead} that can settle early${earliest} once ${formatRatio(c.expedite_quorum)} of ${power} ${voted} and yes is more than ${formatRatio(c.expedite_threshold)} of ALL ${stake ? 'voting power' : 'members'} (not just of the votes cast). Use it for urgent things.`,
        short: words ? `${words} that can settle early.` : `${notShorter ? 'Vote' : 'Shorter vote'} (${period}) that can settle early.`,
    };
}
