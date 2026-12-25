import { Component, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { usePendingSummary } from '@/lib/usePendingWork';

// 路由异常不输出原始响应和堆栈。已发出的单据由批次记录接管。
export function LoadFailure() {
  const pending = usePendingSummary();
  return (
    <section
      role="alert"
      className="mx-auto max-w-xl space-y-4 rounded-xl border bg-background p-6"
    >
      <h1 className="text-lg font-semibold">页面暂时无法打开</h1>
      <p className="text-sm">
        请返回工作台后重试。若刚才已发送单据，请先在批次记录中核实，避免重复创建。
      </p>
      {pending && (
        <p className="text-sm">仍有未完成的工作，暂时不能重新加载。{pending}</p>
      )}
      <div className="flex flex-wrap gap-4 text-sm">
        <Link className="underline" to="/">
          返回工作台
        </Link>
        <Link className="underline" to="/batches">
          批次记录
        </Link>
        <button
          disabled={!!pending}
          className="underline disabled:opacity-50"
          onClick={() => window.location.reload()}
        >
          重新加载应用
        </button>
      </div>
    </section>
  );
}

export class OptionalScene extends Component<{ children: ReactNode }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}
