import {
  type ReactNode,
  type ReactElement,
  Children,
  cloneElement,
  isValidElement,
  Fragment,
} from "react";

type Piece = { kind: "separator" } | { kind: "node"; node: ReactNode };

function wrapWithAll(
  child: ReactNode,
  wrappers: readonly ReactElement[],
): ReactNode {
  return wrappers.reduceRight(
    // @ts-expect-error: TODO
    (acc, wrapper) => cloneElement(wrapper, wrapper.props, acc),
    child,
  );
}

function splitTextPreservingWhitespace(text: string): string[] {
  // Keeps whitespace runs as separate tokens.
  return text.split(/(\s+)/u).filter((s) => s.length > 0);
}

function splitLineIntoWords(line: ReactNode): ReactNode[] {
  function visit(node: ReactNode, wrappers: readonly ReactElement[]): Piece[] {
    if (node == null || typeof node === "boolean") {
      return [];
    }

    if (typeof node === "string" || typeof node === "number") {
      return splitTextPreservingWhitespace(String(node)).map((part) =>
        /\s/u.test(part)
          ? { kind: "separator" as const }
          : { kind: "node" as const, node: wrapWithAll(part, wrappers) },
      );
    }

    if (Array.isArray(node)) {
      return node.flatMap((child) => visit(child, wrappers));
    }

    if (isValidElement(node)) {
      if (node.type === Fragment) {
        return [{ kind: "node", node: wrapWithAll(node, wrappers) }];
      }

      return Children.toArray(
        (node.props as { children?: ReactNode }).children,
      ).flatMap((child) => visit(child, [...wrappers, node]));
    }

    return [];
  }

  const pieces = visit(line, []);
  const out: ReactNode[] = [];
  let current: ReactNode[] = [];

  const flush = () => {
    if (current.length === 0) return;
    if (current.length === 1) out.push(current[0]);
    else out.push(<Fragment key={out.length}>{current}</Fragment>);
    current = [];
  };

  for (const piece of pieces) {
    if (piece.kind === "separator") {
      flush();
    } else {
      current.push(piece.node);
    }
  }
  flush();

  return out;
}

function zipWords(lines: ReactNode[][]): ReactNode[][] {
  const columns: ReactNode[][] = [];
  const maxWords = Math.max(...lines.map((line) => line.length));
  for (let i = 0; i < maxWords; i++)
    columns.push(lines.map((line) => (i < line.length ? line[i] : null)));
  return columns;
}

// TIL: symbol props are not supported - https://github.com/facebook/react/issues/7552
type ExProps = {
  readonly children: ReactNode;
  readonly number?: string;
  readonly _nested?: boolean;
};

const kind = Symbol("kind");

function isEx(element: ReactElement): element is ReactElement<ExProps> {
  return (element.type as { [kind]?: string })[kind] === "Ex";
}

function isExLine(element: ReactElement): element is ReactElement<ExLineProps> {
  return (element.type as { [kind]?: string })[kind] === "Ex.Line";
}

export function Ex({ children, number, _nested: nested }: ExProps): ReactNode {
  const c = Children.toArray(children);
  const subExes: ReactElement<ExProps>[] = [];
  const glossLines: ReactNode[] = [];
  const translateLines: ReactNode[] = [];
  Children.forEach(c, (child) => {
    if (isValidElement(child)) {
      // Use displayName and not type because function identity can change
      // during HMR, causing the tree to fail to partially re-render
      if (isExLine(child)) {
        if (child.props.translation) translateLines.push(child.props.children);
        else glossLines.push(child.props.children);
      } else if (isEx(child)) {
        subExes.push(child);
      } else {
        throw new Error(`Invalid child of Ex: ${child.type}`);
      }
    } else {
      throw new Error(`Invalid child of Ex: ${child}`);
    }
  });
  const isNumbered = Boolean(
    number && /[a-z]|(?<numeric>\d)/iu.exec(number)?.groups!.numeric,
  );
  const defaultChildMarker =
    typeof number === "undefined"
      ? (i: number) => `(${i})`
      : isNumbered
        ? (i: number) => `${String.fromCharCode(97 + i)}.`
        : () => {
            throw new Error(
              "Must provide explicit numbers for descendants of alpha numbers",
            );
          };
  const content = (
    <>
      <div className="gloss-ex-columns">
        {zipWords(glossLines.map(splitLineIntoWords)).map((column, i) => (
          <div key={`column-${i}`} className="gloss-ex-column">
            {column.map((word, j) => (
              <div key={`word-${j}`}>{word}</div>
            ))}
          </div>
        ))}
      </div>
      {translateLines.map((line, i) => (
        <div key={`translate-${i}`}>{line}</div>
      ))}
      {subExes.length > 0 && (
        <ol>
          {subExes.map((ex, i) =>
            cloneElement(ex, {
              number: ex.props.number ?? defaultChildMarker(i),
              key: `sub-ex-${i}`,
              _nested: true,
            }),
          )}
        </ol>
      )}
    </>
  );
  const elem = <li data-marker={number || ""}>{content}</li>;
  return nested ? elem : <ol className="gloss-ex">{elem}</ol>;
}

Ex[kind] = "Ex";

type ExLineProps = {
  readonly children: ReactNode;
  readonly translation?: boolean;
};

Ex.Line = function Line(_props: ExLineProps): never {
  throw new Error("Ex.Line must be used inside an Ex");
};

(Ex.Line as { [kind]?: string })[kind] = "Ex.Line";

Ex.Group = function Group({ children }: { children: ReactNode }): ReactNode {
  return (
    <ol className="gloss-ex">
      {Children.map(children, (child, i) =>
        isValidElement(child) && isEx(child)
          ? cloneElement(child, {
              key: `group-${i}`,
              number: child.props.number ?? `(${i + 1})`,
              _nested: true,
            })
          : child,
      )}
    </ol>
  );
};
