import type { ComponentProps } from 'react';
import { Link } from 'react-router';
import { ItemCacheDemo } from '../demos/ItemCacheDemo.tsx';
import { RequestPath } from '../demos/RequestPath.tsx';
import { SharingDemo } from '../demos/SharingDemo.tsx';
import { Callout } from './Callout.tsx';
import { CodeBlock } from './CodeBlock.tsx';
import { SectionHeading, SubHeading } from './Heading.tsx';
import { Tabs } from './Tabs.tsx';

/** What the .mdx pages can use without an import. */
export const mdxComponents = {
  a: PageLink,
  h2: SectionHeading,
  h3: SubHeading,
  pre: CodeBlock,
  table: ScrollingTable,
  Callout,
  ItemCacheDemo,
  RequestPath,
  SharingDemo,
  Tabs,
};

function PageLink({ href = '', ...props }: ComponentProps<'a'>) {
  return href.startsWith('/') ? (
    <Link to={href} {...props} />
  ) : (
    <a href={href} {...props} />
  );
}

/** A wide table scrolls by itself, not the whole page. */
function ScrollingTable(props: ComponentProps<'table'>) {
  return (
    <div className="table">
      <table {...props} />
    </div>
  );
}
