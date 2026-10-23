import test from 'node:test';
import assert from 'node:assert/strict';
import {botAddress,letterWord,sentTo} from '../scripts/bot-mail.mjs';

test('a bot is a number or a name on the bots domain', () => {
 assert.equal(botAddress(3),'bot3@bots.memesticker.win');
 assert.equal(botAddress(' Bot7 '),'bot7@bots.memesticker.win');
 assert.equal(botAddress('support'),'support@bots.memesticker.win');
 assert.throws(()=>botAddress(''));
 assert.throws(()=>botAddress('a@b'));
});

test('a letter belongs to the bot it was sent to, and not to bot10 when it is bot1', () => {
 const letter={to:['Bot 1 <BOT1@bots.memesticker.win>'],cc:null};
 assert.equal(sentTo(letter,botAddress(1)),true);
 assert.equal(sentTo(letter,botAddress(2)),false);
 assert.equal(sentTo({to:['bot10@bots.memesticker.win']},botAddress(1)),false);
});

test('the count of letters is said the Russian way', () => {
 assert.deepEqual([1,2,5,11,12,21,22,25].map(letterWord),['письмо','письма','писем','писем','писем','письмо','письма','писем']);
});
