import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

type Request = {
  title: string;
  message: string;
  label?: string;
  confirm?: string;
  initial?: string;
};
/** 使用应用内对话框，组件卸载或取代旧问题时等同取消。 */
export function useDecision() {
  const [request, setRequest] = useState<Request | null>(null);
  const [value, setValue] = useState('');
  const resolve = useRef<((answer: string | null) => void) | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      resolve.current?.(null);
      resolve.current = null;
    };
  }, []);
  const ask = useCallback((question: Request) => {
    if (!mounted.current) return Promise.resolve(null);
    resolve.current?.(null);
    setRequest(question);
    setValue(question.initial ?? '');
    return new Promise<string | null>((done) => {
      resolve.current = done;
    });
  }, []);
  const close = (answer: string | null) => {
    resolve.current?.(answer);
    resolve.current = null;
    setRequest(null);
  };
  const confirm = useCallback(
    async (message: string, title = '确认操作', button = '确认') =>
      (await ask({ message, title, confirm: button })) !== null,
    [ask],
  );
  const prompt = useCallback(
    (message: string, label: string, initial = '') =>
      ask({ message, title: label, label, initial }),
    [ask],
  );
  const dialog = request ? (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close(null);
      }}
    >
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogTitle>{request.title}</DialogTitle>
        <DialogDescription className="whitespace-pre-wrap break-words">
          {request.message}
        </DialogDescription>
        {request.label ? (
          <Input
            aria-label={request.label}
            maxLength={512}
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
        ) : null}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => close(null)}>
            取消
          </Button>
          <Button
            type="button"
            disabled={!!request.label && !value.trim()}
            onClick={() => close(value.trim())}
          >
            {request.confirm ?? '确认'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  ) : null;
  return { confirm, prompt, dialog };
}
