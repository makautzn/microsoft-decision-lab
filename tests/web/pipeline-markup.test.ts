import { describe, expect, it } from 'vitest';
import {
  funnelRowsOf,
  hygieneProblems,
  named,
  tableRowsOf,
  tableWithCaption,
  textOf,
} from './pipeline-markup';

/*
 * The render tests of the Pipeline tab lean on these readers and on `hygieneProblems`. A check that finds nothing
 * proves nothing unless it is known to find something, so each rule is shown here on markup that breaks it.
 */

const page = (body: string): string => `<main><h1>Page</h1>${body}</main>`;

describe('hygieneProblems', () => {
  it('finds nothing wrong with markup that is in order', () => {
    const html = page(
      '<h2>Section</h2><p id="note">A sentence.</p><label for="field">Name</label><input id="field" type="text"/>' +
        '<button type="button">Run</button><svg aria-hidden="true"></svg><td>\u2013</td>' +
        '<div aria-describedby="note" style="width:40%;color:var(--colorNeutralForeground1)"></div>',
    );

    expect(hygieneProblems(html)).toEqual([]);
  });

  it('wants one h1 and no heading level that is skipped', () => {
    expect(hygieneProblems('<h2>Section</h2>')).toEqual([
      'The page has 0 h1 headings, not one.',
      'The h2 "Section" follows no heading.',
    ]);
    expect(hygieneProblems('<h1>One</h1><h1>Two</h1>')).toEqual([
      'The page has 2 h1 headings, not one.',
    ]);
    expect(hygieneProblems(page('<h2>Section</h2><h4>Deep</h4>'))).toEqual([
      'The h4 "Deep" follows an h2.',
    ]);
  });

  it('finds an id that is used twice and a reference to an id that is not on the page', () => {
    expect(hygieneProblems(page('<p id="a">One</p><p id="a">Two</p>'))).toEqual([
      'The id "a" is used twice.',
    ]);
    expect(hygieneProblems(page('<div role="group" aria-labelledby="title">Body</div>'))).toEqual([
      'aria-labelledby points at "title", which is not on the page.',
    ]);
    expect(hygieneProblems(page('<label for="field">Name</label>'))).toEqual([
      'A label is for "field", which is not on the page.',
    ]);
    expect(
      hygieneProblems(
        page('<span id="title">Title</span><div role="group" aria-labelledby="title">Body</div>'),
      ),
    ).toEqual([]);
  });

  it('finds controls and graphics without a name', () => {
    expect(hygieneProblems(page('<input type="text"/>'))).toEqual([
      'An input of type text has no accessible name.',
    ]);
    expect(hygieneProblems(page('<select><option value="a">A</option></select>'))).toEqual([
      'A select has no accessible name.',
    ]);
    expect(
      hygieneProblems(page('<button type="button"><svg aria-hidden="true"></svg></button>')),
    ).toEqual(['A button has no accessible name.']);
    expect(hygieneProblems(page('<svg viewBox="0 0 1 1"></svg>'))).toEqual([
      'An svg is neither hidden from assistive technology nor named.',
    ]);
  });

  it('takes a name from a label, an aria-label or the text of the control', () => {
    expect(hygieneProblems(page('<label for="f">Name</label><input id="f" type="text"/>'))).toEqual(
      [],
    );
    expect(
      hygieneProblems(
        page('<input aria-label="Name" type="text"/><input type="hidden" name="x"/>'),
      ),
    ).toEqual([]);
    expect(
      hygieneProblems(
        page(
          '<button type="button" aria-label="Close"><svg aria-hidden="true"></svg></button><button type="button">Run</button>',
        ),
      ),
    ).toEqual([]);
    expect(hygieneProblems(page('<svg role="img" aria-label="Chart"></svg>'))).toEqual([]);
  });

  it('finds a paragraph that holds a block', () => {
    expect(hygieneProblems(page('<p>Text <div>Inside</div></p>'))).toEqual([
      'A p holds a div: "Text Inside".',
    ]);
    expect(hygieneProblems(page('<p>Text <span>inside</span> <progress></progress></p>'))).toEqual(
      [],
    );
  });

  it('finds the characters the copy avoids, and allows a lone en dash as the mark of a missing value', () => {
    expect(hygieneProblems(page('<p>Run it now!</p>'))).toEqual([
      'The text holds an exclamation mark.',
    ]);
    expect(hygieneProblems(page('<p>Fast\u2013slow</p>'))).toEqual([
      'The text holds an en or em dash.',
    ]);
    expect(hygieneProblems(page('<p>Fast\u2014slow</p>'))).toEqual([
      'The text holds an en or em dash.',
    ]);
    expect(hygieneProblems(page('<p>Launch \u{1F680}</p>'))).toEqual(['The text holds an emoji.']);
    expect(hygieneProblems(page('<p>Time \u2013 not measured</p>'))).toEqual([]);
  });

  it('finds a value that was never formatted, and leaves ordinary words alone', () => {
    for (const broken of ['NaN', 'Infinity', 'undefined', 'null', '[object Object]']) {
      expect(hygieneProblems(page(`<p>Took ${broken} ms</p>`))).toEqual([
        expect.stringContaining('a value that was never formatted'),
      ]);
    }
    expect(
      hygieneProblems(
        page('<p>A nullable field, annulled orders and an undefinedly named thing.</p>'),
      ),
    ).toEqual([]);
  });

  it('finds a colour written into a style, and a number that was never computed', () => {
    expect(hygieneProblems(page('<div style="color:#fff"></div>'))).toEqual([
      'A style writes a colour out: color:#fff',
    ]);
    expect(hygieneProblems(page('<div style="background:rgb(0,0,0)"></div>'))).toEqual([
      'A style writes a colour out: background:rgb(0,0,0)',
    ]);
    expect(hygieneProblems(page('<div style="width:NaN%"></div>'))).toEqual([
      'A style holds a value that was never computed: width:NaN%',
    ]);
  });
});

describe('the readers of markup', () => {
  it('reads text the way a person sees it', () => {
    expect(textOf('<p>One</p><p>two</p>, then &quot;three&quot; &amp; &lt;four&gt;.')).toBe(
      'One two, then "three" & <four>.',
    );
  });

  it('reads a table by its caption, with the header and the cells of each row', () => {
    const html =
      '<table><caption>Figures</caption><tbody><tr><th scope="row">Calls</th><td><div>76</div><div>Note</div></td></tr></tbody></table>' +
      '<table><caption>Other</caption></table>';

    expect(tableRowsOf(tableWithCaption(html, 'Figures'))).toEqual([
      { header: 'Calls', cells: ['76 Note'] },
    ]);
    expect(tableRowsOf(tableWithCaption(html, /^Oth/))).toEqual([]);
    expect(() => tableWithCaption(html, 'Missing')).toThrow('No table has the caption');
  });

  it('splits the funnel into its rows, and names the rows there are when one is missing', () => {
    const html =
      '<ol aria-label="Stages in chain order, then the investigator queue"><li class="a"><div><span>Route</span></div><p>In 4</p></li>' +
      '<li><div><span>Investigator queue</span></div></li></ol>';
    const rows = funnelRowsOf(html);

    expect(rows.map((row) => [row.name, row.text])).toEqual([
      ['Route', 'Route In 4'],
      ['Investigator queue', 'Investigator queue'],
    ]);
    expect(() => named(rows, 'Guard')).toThrow('Found: "Route", "Investigator queue".');
  });
});
