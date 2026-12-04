/**
 * 错误边界。
 *
 * React 的渲染异常会把整棵树卸载，留下一个白屏 —— 用户看到的是"这个网站坏了"，
 * 而不是"哪儿坏了、怎么办"。边界把它变成一条能照做的说明。
 *
 * **不把异常堆栈显示给用户。** 堆栈里有文件路径、变量名，有时还有数据片段；
 * 对用户没用，对攻击者有用。要排查就看控制台 —— 那是开发者的地方。
 */

import { Component, type ErrorInfo, type ReactNode } from "react";
import { SHELL } from "../i18n/shell";
import { currentLang } from "../lib/storage";
import { Button, Empty } from "./bits";

interface Props {
  children: ReactNode;
  /** 出错的是哪一块，用在提示文字里。 */
  where: string;
  onReset?: () => void;
}

interface State {
  failed: boolean;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { failed: false };

  static getDerivedStateFromError(): State {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    // 控制台是开发者的地方，界面不显示堆栈。
    console.error(`[${this.props.where}] ${SHELL[currentLang()].boundaryConsole}`, error, info.componentStack);
  }

  render(): ReactNode {
    if (!this.state.failed) return this.props.children;
    // 类组件拿不到 hook；错误态是少见路径，读 <html lang> 够用
    const m = SHELL[currentLang()];
    return (
      <Empty
        kind="error"
        icon="error"
        title={m.boundaryTitle(this.props.where)}
        body={m.boundaryBody}
        action={
          <Button
            icon="refresh"
            onClick={() => {
              this.setState({ failed: false });
              this.props.onReset?.();
            }}
          >
            {m.retry}
          </Button>
        }
      />
    );
  }
}
