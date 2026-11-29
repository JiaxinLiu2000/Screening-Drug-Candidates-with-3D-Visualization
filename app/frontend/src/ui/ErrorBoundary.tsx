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
import { Icon } from "./Icon";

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
    console.error(`[${this.props.where}] 渲染失败`, error, info.componentStack);
  }

  render(): ReactNode {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="page">
        <div className="empty" data-k="error">
          <Icon name="error" />
          <b>{this.props.where}这一块画不出来</b>
          <p>
            界面出错了，但你的数据没丢。按下面重试；还是不行就刷新页面。
            详细原因在浏览器控制台里。
          </p>
          <button
            type="button"
            className="btn"
            onClick={() => {
              this.setState({ failed: false });
              this.props.onReset?.();
            }}
          >
            <Icon name="refresh" />
            重试
          </button>
        </div>
      </div>
    );
  }
}
