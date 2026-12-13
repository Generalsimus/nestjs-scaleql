import type { Element, Root } from 'hast';
import { toString } from 'hast-util-to-string';
import { visit } from 'unist-util-visit';

/**
 * Writes the title of its column on every table cell. A phone shows a row as a
 * small list, and CSS puts these titles in front of the values.
 */
export function tableLabels() {
  return (tree: Root) =>
    visit(tree, { tagName: 'table' }, (table: Element) => {
      const titles: string[] = [];
      visit(table, { tagName: 'th' }, (cell: Element) => {
        titles.push(toString(cell));
      });
      visit(table, { tagName: 'tr' }, (row: Element) => {
        const cells = row.children.filter(
          (child) => child.type === 'element' && child.tagName === 'td',
        );
        cells.forEach((cell, column) => {
          if (cell.type !== 'element' || !titles[column]) return;
          cell.properties.dataLabel = titles[column];
        });
      });
    });
}
