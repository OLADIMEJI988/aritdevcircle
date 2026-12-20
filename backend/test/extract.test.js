// Unit tests for the text extraction engine (no database needed).
import test from 'node:test';
import assert from 'node:assert/strict';
import { prepareLines, extractFromLines } from '../src/lib/import/extract.js';
import { reviewable } from '../src/lib/import/index.js';

const run = (text) => {
  const { drafts, notes, ignored } = extractFromLines(prepareLines(text.split(/\r\n|\r|\n/)));
  return { qs: drafts.map(reviewable), notes, ignored };
};
const codes = (q) => q.flags.map((f) => f.code);
const errs = (q) => q.flags.filter((f) => f.severity === 'error').map((f) => f.code);

test('the exact example from the brief', () => {
  const { qs } = run(`Question 1: What is the capital of Nigeria?

A. Lagos

B. Abuja

C. Kano

D. Ibadan

Correct Answer: B

Explanation: Abuja is the capital city of Nigeria.`);
  assert.equal(qs.length, 1);
  assert.equal(qs[0].text, 'What is the capital of Nigeria?');
  assert.deepEqual(qs[0].options, ['Lagos', 'Abuja', 'Kano', 'Ibadan']);
  assert.equal(qs[0].correctIndex, 1);
  assert.equal(qs[0].explanation, 'Abuja is the capital city of Nigeria.');
  assert.deepEqual(qs[0].flags, []);
});

test('numbering styles: "1.", "1)", "Q1.", "Question No. 1", "(1)"', () => {
  const body = (label) => `${label} Which planet is known as the Red Planet?\nA. Venus\nB. Mars\nC. Jupiter\nAnswer: B`;
  for (const label of ['1.', '1)', 'Q1.', 'Q 1)', 'Question 1.', 'Question No. 1 -', 'Qn 1:', '(1)', '#1 Question 1:']) {
    if (label.startsWith('#')) continue;
    const { qs } = run(body(label));
    assert.equal(qs.length, 1, label);
    assert.equal(qs[0].text, 'Which planet is known as the Red Planet?', label);
    assert.equal(qs[0].correctIndex, 1, label);
  }
});

test('option label styles: A. A) (A) [A] a. a) A: and "A -"', () => {
  for (const fmt of [(l, t) => `${l}. ${t}`, (l, t) => `${l}) ${t}`, (l, t) => `(${l}) ${t}`, (l, t) => `[${l}] ${t}`, (l, t) => `${l.toLowerCase()}. ${t}`, (l, t) => `${l.toLowerCase()}) ${t}`, (l, t) => `${l}: ${t}`, (l, t) => `${l} - ${t}`]) {
    const { qs } = run(`1. What colour do you get from mixing red and blue?\n${fmt('A', 'Green')}\n${fmt('B', 'Purple')}\n${fmt('C', 'Orange')}\nAnswer: B`);
    assert.deepEqual(qs[0].options, ['Green', 'Purple', 'Orange'], fmt('A', 'x'));
    assert.equal(qs[0].correctIndex, 1);
  }
});

test('answer line variants: letter, lower-case, "Ans.", "Option B", "B. Abuja", option text, "Answer is B"', () => {
  const doc = (ans) => `1. What is the capital of Nigeria?\nA. Lagos\nB. Abuja\nC. Kano\n${ans}`;
  for (const ans of ['Answer: B', 'Correct Answer: b', 'Ans. B', 'Ans: Option B', 'Correct Option: (B)', 'Answer: B. Abuja', 'Answer: B) Abuja', 'Answer: Abuja', 'Right answer - B', 'Answer is B', 'Correct answer B', 'Key: B']) {
    const { qs } = run(doc(ans));
    assert.equal(qs[0].correctIndex, 1, ans);
    assert.deepEqual(errs(qs[0]), [], ans);
  }
});

test('explanation labels and multi-line explanations; explanation never swallows the next question', () => {
  const { qs } = run(`1. What is the boiling point of water at sea level?
A. 90 C
B. 100 C
C. 110 C
Answer: B
Rationale: Water boils at 100 degrees Celsius
at standard atmospheric pressure.

2. How many days are in a leap year?
A. 365
B. 366
Answer: B
Reason: An extra day is added in February.
3. Which gas do plants absorb?
A. Oxygen
B. Carbon dioxide
Answer: B`);
  assert.equal(qs.length, 3);
  assert.equal(qs[0].explanation, 'Water boils at 100 degrees Celsius at standard atmospheric pressure.');
  assert.equal(qs[1].explanation, 'An extra day is added in February.');
  assert.equal(qs[2].explanation, '');
  assert.equal(qs[2].text, 'Which gas do plants absorb?');
});

test('questions with no explanation keep a blank explanation (nothing is invented)', () => {
  const { qs } = run('1. Is the sky blue on a clear day?\nA. True\nB. False\nAnswer: A');
  assert.equal(qs[0].explanation, '');
  assert.deepEqual(qs[0].flags, []);
});

test('wrapped stem and wrapped option text', () => {
  const { qs } = run(`1. Which of the following describes the process by which
plants make food using sunlight, water and carbon dioxide?
A. Respiration
B. Photosynthesis which takes
place in the chloroplasts
C. Digestion
Answer: B`);
  assert.equal(qs[0].text, 'Which of the following describes the process by which plants make food using sunlight, water and carbon dioxide?');
  assert.equal(qs[0].options[1], 'Photosynthesis which takes place in the chloroplasts');
  assert.equal(qs[0].correctIndex, 1);
});

test('inline options on one line', () => {
  const { qs } = run('1. What is 2 + 2? (A) 3 (B) 4 (C) 5 (D) 6\nAnswer: B\n2. Capital of Ghana?\nA. Accra B. Kumasi C. Tamale\nAnswer: A');
  assert.equal(qs.length, 2);
  assert.equal(qs[0].text, 'What is 2 + 2?');
  assert.deepEqual(qs[0].options, ['3', '4', '5', '6']);
  assert.equal(qs[0].correctIndex, 1);
  assert.deepEqual(qs[1].options, ['Accra', 'Kumasi', 'Tamale']);
  assert.equal(qs[1].correctIndex, 0);
});

test('correct answer marked on the option itself is accepted with a "please confirm" warning', () => {
  for (const marked of ['*B. Abuja', 'B. Abuja *', 'B. Abuja ✓', 'B. Abuja (correct)', '✓ B. Abuja']) {
    const { qs } = run(`1. What is the capital of Nigeria?\nA. Lagos\n${marked}\nC. Kano`);
    assert.equal(qs[0].correctIndex, 1, marked);
    assert.equal(qs[0].options[1], 'Abuja', marked);
    assert.ok(codes(qs[0]).includes('ANSWER_FROM_MARKER'), marked);
    assert.deepEqual(errs(qs[0]), [], marked);
  }
});

test('missing / ambiguous / conflicting answers are flagged and NEVER guessed', () => {
  const none = run('1. What is the capital of Nigeria?\nA. Lagos\nB. Abuja\nC. Kano').qs[0];
  assert.equal(none.correctIndex, null);
  assert.ok(errs(none).includes('NO_ANSWER'));

  const multi = run('1. Which are primary colours?\nA. Red\nB. Blue\nC. Green\nAnswer: A, B').qs[0];
  assert.equal(multi.correctIndex, null);
  assert.ok(errs(multi).includes('AMBIGUOUS_ANSWER'));

  const nomatch = run('1. What is the capital of Nigeria?\nA. Lagos\nB. Abuja\nAnswer: E').qs[0];
  assert.equal(nomatch.correctIndex, null);
  assert.ok(errs(nomatch).includes('ANSWER_NO_MATCH'));

  const conflict = run('1. What is the capital of Nigeria?\nA. Lagos\n*B. Abuja\nC. Kano\nAnswer: C').qs[0];
  assert.equal(conflict.correctIndex, null);
  assert.ok(errs(conflict).includes('CONFLICTING_ANSWERS'));

  const letterVsText = run('1. What is the capital of Nigeria?\nA. Lagos\nB. Abuja\nAnswer: A. Abuja').qs[0];
  assert.equal(letterVsText.correctIndex, null);
  assert.ok(errs(letterVsText).includes('AMBIGUOUS_ANSWER'));

  const twice = run('1. What is the capital of Nigeria?\nA. Lagos\nB. Abuja\nAnswer: A\nCorrect Answer: B').qs[0];
  assert.equal(twice.correctIndex, null);
  assert.ok(errs(twice).includes('CONFLICTING_ANSWERS'));
});

test('missing options, a single option, six options and empty option text are flagged', () => {
  const noOpts = run('1. A question that has no options at all?\nAnswer: B\n2. Another normal question here?\nA. x\nB. y\nAnswer: A').qs;
  assert.equal(noOpts.length, 2);
  assert.ok(errs(noOpts[0]).includes('FEW_OPTIONS'));
  assert.deepEqual(errs(noOpts[1]), []);

  const one = run('1. Only one option is provided here?\nA. Lonely\nAnswer: A').qs[0];
  assert.ok(errs(one).includes('FEW_OPTIONS'));

  const six = run('1. Pick the right one from many choices?\nA. a1\nB. b1\nC. c1\nD. d1\nE. e1\nF. f1\nAnswer: A').qs[0];
  assert.ok(errs(six).includes('MANY_OPTIONS'));

  const blank = run('1. Which option is empty in this one?\nA. Real\nB.\nC. Also real\nAnswer: B').qs[0];
  assert.equal(blank.correctIndex, null); // the answer pointed at an empty option
  assert.ok(errs(blank).includes('ANSWER_IS_BLANK'));
});

test('limits are flagged, never silently truncated', () => {
  const long = 'x'.repeat(130);
  const { qs } = run(`1. ${'Q'.repeat(310)}\nA. ${long}\nB. ok\nAnswer: B\nExplanation: ${'e'.repeat(250)}`);
  assert.ok(errs(qs[0]).includes('TEXT_TOO_LONG'));
  assert.ok(errs(qs[0]).includes('OPTION_TOO_LONG'));
  assert.ok(errs(qs[0]).includes('EXPLANATION_TOO_LONG'));
  assert.equal(qs[0].text.length, 310);
  assert.equal(qs[0].explanation.length, 250);
  assert.equal(qs[0].options[0].length, 130);
});

test('duplicate option text is an error', () => {
  const { qs } = run('1. Which is right in this question?\nA. Same\nB. Same\nAnswer: A');
  assert.ok(errs(qs[0]).includes('DUPLICATE_OPTIONS'));
});

test('unnumbered questions are detected by their option block', () => {
  const { qs } = run(`General Knowledge Quiz

What is the capital of Nigeria?
A. Lagos
B. Abuja
Answer: B
Explanation: Abuja is the capital.

Which ocean is the largest on Earth?
A. Atlantic
B. Pacific
Answer: B

Which continent is Egypt in?
A. Asia
B. Africa
Answer: B`);
  assert.equal(qs.length, 3);
  assert.equal(qs[0].text, 'What is the capital of Nigeria?');
  assert.equal(qs[0].explanation, 'Abuja is the capital.');
  assert.equal(qs[1].text, 'Which ocean is the largest on Earth?');
  assert.equal(qs[1].explanation, '');
  assert.equal(qs[2].text, 'Which continent is Egypt in?');
});

test('trailing answer key is matched by question number; conflicts with inline answers are flagged', () => {
  const { qs } = run(`1. Which is the largest planet?
A. Earth
B. Jupiter
2. Which is the smallest prime number?
A. 1
B. 2
3. Which colour is a ripe banana?
A. Yellow
B. Blue

Answer Key
1. B
2-B
3) A`);
  assert.deepEqual(qs.map((q) => q.correctIndex), [1, 1, 0]);
  const conflict = run('1. Which is the largest planet?\nA. Earth\nB. Jupiter\nAnswer: A\n\nAnswers\n1. B').qs[0];
  assert.ok(errs(conflict).includes('CONFLICTING_ANSWERS'));
  assert.equal(conflict.correctIndex, null);
});

test('compact answer keys on one line', () => {
  const { qs } = run(`1. First question about science?\nA. x\nB. y\n2. Second question about maths?\nA. x\nB. y\n3. Third question about art?\nA. x\nB. y\n\nANSWERS\n1-B, 2-A, 3-B`);
  assert.deepEqual(qs.map((q) => q.correctIndex), [1, 0, 1]);
});

test('Markdown exports (bold, escapes, bullets, headings)', () => {
  const { qs } = run(`# Quiz

**Question 1:** What is the capital of Nigeria?

- A\\. Lagos
- B\\. Abuja
- C\\. Kano

**Correct Answer:** B

**Explanation:** Abuja is the capital city of Nigeria.

2\\. Which is the largest ocean?

* A) Atlantic
* B) Pacific

Answer: B`);
  assert.equal(qs.length, 2);
  assert.deepEqual(qs[0].options, ['Lagos', 'Abuja', 'Kano']);
  assert.equal(qs[0].correctIndex, 1);
  assert.equal(qs[0].explanation, 'Abuja is the capital city of Nigeria.');
  assert.equal(qs[1].correctIndex, 1);
});

test('section / day headings reset numbering and never leak into explanations', () => {
  const { qs } = run(`Day 1
1. Question one about history?
A. a
B. b
Answer: A
Explanation: Because history.

SCIENCE

Day 2
1. Question two about science?
A. a
B. b
Answer: B`);
  assert.equal(qs.length, 2);
  assert.equal(qs[0].explanation, 'Because history.');
  assert.equal(qs[1].text, 'Question two about science?');
});

test('page numbers and "Page x of y" lines are ignored', () => {
  const { qs } = run('1. Which month has the fewest days?\nA. January\nB. February\n2\nPage 2 of 9\nAnswer: B\nExplanation: February has 28 days.\n- 3 -\n2. Which is a mammal in this list?\nA. Whale\nB. Shark\nAnswer: A');
  assert.equal(qs.length, 2);
  assert.equal(qs[0].explanation, 'February has 28 days.');
});

test('text that cannot be placed is flagged, not merged or dropped silently', () => {
  const { qs } = run('1. Which is the capital of Ghana?\nA. Accra\nB. Kumasi\nAnswer: A\n\nSome stray sentence that belongs nowhere really.\n\n2. Which is the capital of Togo?\nA. Lome\nB. Accra\nAnswer: A');
  assert.equal(qs.length, 2);
  assert.equal(qs[0].explanation, '');
  assert.ok(codes(qs[0]).includes('UNRECOGNISED_TEXT'));
  assert.match(qs[0].flags.find((f) => f.code === 'UNRECOGNISED_TEXT').message, /stray sentence/);
});

test('a numbering gap or restart is surfaced as a warning', () => {
  const { qs } = run('1. First question about maths?\nA. a\nB. b\nAnswer: A\n3. Third question about maths?\nA. a\nB. b\nAnswer: A');
  assert.equal(qs.length, 2);
  assert.ok(codes(qs[1]).includes('NUMBER_GAP'));
});

test('numbers that look like decimals or times do not start questions', () => {
  const { qs } = run('1. What is the value of pi to two places?\nA. 3.14\nB. 3.41\nAnswer: A\nExplanation: Pi is about 3.14159.');
  assert.equal(qs.length, 1);
  assert.deepEqual(qs[0].options, ['3.14', '3.41']);
});

test('a stem that merely starts with "A." initials or the article A is not an option', () => {
  const { qs } = run('1. A bank holds money for customers. What is that service called?\nA. Saving\nB. Lending\nAnswer: A');
  assert.equal(qs.length, 1);
  assert.equal(qs[0].text, 'A bank holds money for customers. What is that service called?');
});

test('Windows (CRLF) and old Mac (CR) line endings', () => {
  for (const nl of ['\r\n', '\r']) {
    const { qs } = run(['1. Which is a fruit in this list?', 'A. Apple', 'B. Table', 'Answer: A', 'Explanation: An apple is a fruit.'].join(nl));
    assert.equal(qs.length, 1);
    assert.equal(qs[0].explanation, 'An apple is a fruit.');
  }
});

test('Unicode content is preserved exactly', () => {
  const { qs } = run('1. Quelle est la capitale du Bénin ? 🇧🇯\nA. Cotonou\nB. Porto-Novo\nAnswer: B\nExplanation: Porto-Novo est la capitale officielle — Cotonou est la plus grande ville.');
  assert.equal(qs[0].text, 'Quelle est la capitale du Bénin ? 🇧🇯');
  assert.equal(qs[0].explanation, 'Porto-Novo est la capitale officielle — Cotonou est la plus grande ville.');
});

test('a document with numeric option labels is reported clearly instead of producing silent garbage', () => {
  const { qs, notes } = run('1. What is two plus two in this quiz?\n1) Three\n2) Four\n3) Five\nAnswer: 2\n2. What is three plus three in this quiz?\n1) Five\n2) Six\n3) Seven\nAnswer: 2\n3. What is four plus four in this quiz?\n1) Eight\n2) Nine\n3) Ten\nAnswer: 1');
  assert.ok(qs.every((q) => errs(q).length > 0) || notes.some((n) => n.code === 'OPTIONS_NOT_RECOGNISED'));
});

test('two-option true/false questions work', () => {
  const { qs } = run('1. The Earth orbits the Sun.\nA. True\nB. False\nAnswer: A\nExplanation: It takes about 365 days.');
  assert.deepEqual(qs[0].options, ['True', 'False']);
  assert.equal(qs[0].correctIndex, 0);
});

test('a document with no recognisable questions yields nothing (the caller reports it)', () => {
  const { qs } = run('Dear students,\nPlease bring your calculators tomorrow.\nRegards,\nThe teacher');
  assert.equal(qs.length, 0);
});

test('lots of questions stay in document order', () => {
  const text = Array.from({ length: 120 }, (_, i) => `${i + 1}. Generated question number ${i + 1} about topic?\nA. one\nB. two\nC. three\nAnswer: ${'ABC'[i % 3]}\nExplanation: Because ${i + 1}.`).join('\n\n');
  const { qs } = run(text);
  assert.equal(qs.length, 120);
  qs.forEach((q, i) => {
    assert.equal(q.text, `Generated question number ${i + 1} about topic?`);
    assert.equal(q.correctIndex, i % 3);
    assert.equal(q.explanation, `Because ${i + 1}.`);
  });
});
