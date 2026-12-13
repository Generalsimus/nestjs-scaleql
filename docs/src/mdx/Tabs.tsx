import {
  Children,
  cloneElement,
  Fragment,
  isValidElement,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
  useId,
  useRef,
  useState,
} from 'react';
import styles from './Tabs.module.css';

/** Shows one of several code blocks. Their titles are the names of the tabs. */
export function Tabs({ children }: { children: ReactNode }) {
  const id = useId();
  const list = useRef<HTMLDivElement>(null);
  const [selected, setSelected] = useState(0);
  const blocks = findBlocks(children);

  const onKeyDown = (event: KeyboardEvent) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (!step) return;
    const next = (selected + step + blocks.length) % blocks.length;
    setSelected(next);
    list.current?.querySelectorAll('button')[next].focus();
  };

  return (
    <div className={styles.tabs}>
      <div role="tablist" ref={list} onKeyDown={onKeyDown}>
        {blocks.map((block, index) => (
          <button
            key={index}
            type="button"
            role="tab"
            id={`${id}-${index}`}
            aria-selected={index === selected}
            aria-controls={`${id}-panel`}
            tabIndex={index === selected ? 0 : -1}
            onClick={() => setSelected(index)}
          >
            {block.props.title}
          </button>
        ))}
      </div>
      <div
        role="tabpanel"
        id={`${id}-panel`}
        aria-labelledby={`${id}-${selected}`}
      >
        {cloneElement(blocks[selected], { title: undefined })}
      </div>
    </div>
  );
}

type Block = ReactElement<{ title?: string; children?: ReactNode }>;

/** Shiki puts each code block in a fragment, and MDX adds line breaks. */
function findBlocks(children: ReactNode): Block[] {
  return Children.toArray(children)
    .filter((child): child is Block => isValidElement(child))
    .flatMap((child) =>
      child.type === Fragment ? findBlocks(child.props.children) : child,
    );
}
