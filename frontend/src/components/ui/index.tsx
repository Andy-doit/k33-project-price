'use client';

/**
 * Lớp giao diện dùng chung, dựng trên Radix Themes. Mọi màn dùng các thành phần ở đây để cùng một kiểu.
 * Giữ cách gọi giống thẻ HTML gốc (value, onChange) để phần xử lý không phải đổi.
 */
import React from 'react';
import {
  Button as RadixButton,
  Checkbox as RadixCheckbox,
  Dialog,
  IconButton,
  Radio,
  Reset,
  Select as RadixSelect,
  TextArea as RadixTextArea,
  TextField,
  Tooltip,
} from '@radix-ui/themes';
import { Info } from 'lucide-react';

type ButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  /** plain: giữ nguyên kiểu riêng (dòng danh sách, ô bảng, thẻ chọn). */
  variant?: 'primary' | 'dark' | 'success' | 'warn' | 'danger' | 'softDanger' | 'secondary' | 'link' | 'icon' | 'plain';
  size?: '1' | '2' | '3';
};

const LOOK = {
  primary: { variant: 'solid', color: 'blue', highContrast: false },
  // Nút hành động chính của mỗi màn: xanh K33 (trước đây đen)
  dark: { variant: 'solid', color: 'blue', highContrast: false },
  success: { variant: 'solid', color: 'green', highContrast: false },
  warn: { variant: 'solid', color: 'amber', highContrast: false },
  danger: { variant: 'solid', color: 'red', highContrast: false },
  softDanger: { variant: 'soft', color: 'red', highContrast: false },
  secondary: { variant: 'surface', color: 'gray', highContrast: true },
  link: { variant: 'ghost', color: 'blue', highContrast: false },
} as const;

/**
 * Chú thích khi rê chuột hoặc dùng bàn phím tới nút.
 * Nút có khai báo title thì luôn được bọc, kể cả lúc title đang trống (chỉ tắt việc hiện):
 * nếu lúc bọc lúc không, React dựng lại nút và người dùng mất chỗ đang focus.
 */
function withTip(element: React.ReactElement, tip: React.ReactNode, declared: boolean) {
  if (!declared) return element;
  return (
    <Tooltip content={tip} open={tip ? undefined : false}>
      {element}
    </Tooltip>
  );
}

/**
 * Nút dùng chung. Có `title` thì hiện thành chú thích của app (hiện nhanh, dùng được bằng bàn phím) thay cho chú thích trình duyệt.
 * Nút chỉ có icon (`variant="icon"`) bắt buộc có `aria-label`: chữ này vừa cho trình đọc màn hình, vừa hiện khi rê chuột.
 */
export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(function Button(allProps, ref) {
  const { variant = 'secondary', size = '2', color: _color, title, ...props } = allProps;
  const declared = 'title' in allProps;
  if (variant === 'plain') {
    return (
      <Reset>
        <button ref={ref} title={title} {...props} />
      </Reset>
    );
  }
  if (variant === 'icon') {
    return withTip(<IconButton ref={ref} size={size} variant="ghost" color="gray" {...props} />, title ?? props['aria-label'], true);
  }
  return withTip(<RadixButton ref={ref} size={size} {...LOOK[variant]} {...props} />, title, declared);
});

/**
 * Icon ⓘ cạnh một chữ khó (PPXD, All-in, DIM…): rê chuột hoặc Tab tới để đọc giải thích ngắn.
 * Bấm vào không làm gì, nên đặt được trong tiêu đề cột hay nhãn ô nhập.
 */
export function InfoTip({ text, label = 'Giải thích' }: { text: React.ReactNode; label?: string }) {
  return (
    <Tooltip content={text}>
      <span
        tabIndex={0}
        role="img"
        aria-label={typeof text === 'string' ? `${label}: ${text}` : label}
        className="ml-1 inline-flex cursor-help align-middle text-slate-500 outline-none hover:text-blue-600 focus-visible:rounded-full focus-visible:ring-2 focus-visible:ring-blue-600"
      >
        <Info className="h-3.5 w-3.5" aria-hidden="true" />
      </span>
    </Tooltip>
  );
}

/** Giải thích ngắn các chữ viết tắt trong bảng giá, dùng chung cho mọi màn */
export const TERM_HINTS = {
  base: 'Cước gốc: giá trong file của nhà cung cấp theo mức cân, chưa cộng phụ phí.',
  ppxd: 'PPXD: phụ phí xăng dầu, tính theo % trên cước gốc theo mức nhà cung cấp công bố.',
  other: 'Phí khác: các phụ phí bắt buộc của nhà cung cấp đã được duyệt.',
  vat: 'VAT: thuế giá trị gia tăng. Có file đã gồm VAT trong giá, có file phải cộng thêm.',
  allin: 'All-in: tổng phải trả = cước gốc + PPXD + phí khác + VAT. Đây là giá vốn, chưa cộng mức lời.',
  dim: 'DIM: cân quy đổi theo thể tích = dài × rộng × cao (cm) ÷ hệ số. Tính cước theo số lớn hơn giữa cân thật và cân quy đổi.',
  sell: 'Giá bán khách: giá All-in cộng mức lời đang áp cho khách và tuyến này.',
} as const;

type InputProps = Omit<React.InputHTMLAttributes<HTMLInputElement>, 'size' | 'color'>;

export const Input = React.forwardRef<HTMLInputElement, InputProps>(function Input({ type = 'text', ...rawProps }, ref) {
  // Ô nào cũng có id: trình duyệt tự điền được, nhãn gắn đúng ô, console không cảnh báo
  const autoId = React.useId();
  const props = rawProps.id || rawProps.name ? rawProps : { ...rawProps, id: autoId };
  // Ô chọn file không có bản Radix.
  if (type === 'file' || type === 'hidden') return <input ref={ref} type={type} {...props} />;
  if (type === 'radio') {
    const { value, ...rest } = props;
    return <Radio ref={ref} value={String(value ?? '')} {...rest} />;
  }
  const fieldType = type as TextField.RootProps['type'];
  return <TextField.Root ref={ref} type={fieldType} {...(props as TextField.RootProps)} />;
});

interface CheckboxProps {
  checked?: boolean;
  defaultChecked?: boolean;
  disabled?: boolean;
  id?: string;
  className?: string;
  title?: string;
  'aria-label'?: string;
  onChange?: (event: { target: { checked: boolean } }) => void;
  onClick?: React.MouseEventHandler<HTMLButtonElement>;
}

export function Checkbox({ onChange, ...props }: CheckboxProps) {
  return <RadixCheckbox {...props} onCheckedChange={(next) => onChange?.({ target: { checked: next === true } })} />;
}

/** Radix không cho giá trị rỗng, nên đổi qua một chữ đại diện. */
const EMPTY = '__empty__';

interface SelectProps {
  value?: string | number;
  defaultValue?: string | number;
  disabled?: boolean;
  required?: boolean;
  name?: string;
  id?: string;
  className?: string;
  title?: string;
  size?: '1' | '2' | '3';
  'aria-label'?: string;
  onChange?: (event: { target: { value: string } }) => void;
  children: React.ReactNode;
}

type OptionElement = React.ReactElement<{ value?: string | number; disabled?: boolean; children?: React.ReactNode; label?: string }>;

function renderOptions(children: React.ReactNode): React.ReactNode {
  return React.Children.map(children, (child) => {
    if (!React.isValidElement(child)) return null;
    const element = child as OptionElement;
    if (element.type === React.Fragment) return renderOptions(element.props.children);
    if (element.type === 'optgroup') {
      return (
        <RadixSelect.Group>
          <RadixSelect.Label>{element.props.label}</RadixSelect.Label>
          {renderOptions(element.props.children)}
        </RadixSelect.Group>
      );
    }
    const raw = String(element.props.value ?? React.Children.toArray(element.props.children).join(''));
    return (
      <RadixSelect.Item value={raw === '' ? EMPTY : raw} disabled={element.props.disabled}>
        {element.props.children}
      </RadixSelect.Item>
    );
  });
}

export function Select({ value, defaultValue, onChange, children, size = '2', disabled, required, name, ...trigger }: SelectProps) {
  const encode = (v: string | number | undefined) => (v === undefined ? undefined : String(v) === '' ? EMPTY : String(v));
  return (
    <RadixSelect.Root
      size={size}
      value={encode(value)}
      defaultValue={encode(defaultValue)}
      disabled={disabled}
      required={required}
      name={name}
      onValueChange={(next) => onChange?.({ target: { value: next === EMPTY ? '' : next } })}
    >
      <RadixSelect.Trigger {...trigger} />
      <RadixSelect.Content position="popper">{renderOptions(children)}</RadixSelect.Content>
    </RadixSelect.Root>
  );
}

export const TextArea = React.forwardRef<HTMLTextAreaElement, Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, 'color'>>(
  function TextArea(props, ref) {
    return <RadixTextArea ref={ref} {...(props as React.ComponentProps<typeof RadixTextArea>)} />;
  },
);

interface ModalProps {
  onClose: () => void;
  /** false: không cho đóng (đang xử lý dở). */
  dismissable?: boolean;
  /** false: bấm ra ngoài không đóng (tránh mất nội dung đang sửa). */
  closeOnOutside?: boolean;
  /** Bề rộng và bố cục của hộp. */
  className?: string;
  /** drawer: ngăn trượt sát cạnh phải. */
  side?: 'center' | 'drawer';
  /**
   * Chỗ đưa tiêu điểm về khi đóng mà nút mở hộp không còn (hộp tự mở sau khi đổi màn):
   * vd. dòng của phiếu vừa xem. Không khai thì như cũ.
   */
  returnFocus?: () => HTMLElement | null;
  children: React.ReactNode;
}

/** Hộp thoại: giữ tiêu điểm bên trong, đóng bằng Esc hoặc bấm ra ngoài. Tiêu đề phải bọc trong ModalTitle. */
export function Modal({ onClose, dismissable = true, closeOnOutside = true, className = '', side = 'center', returnFocus, children }: ModalProps) {
  // Hộp bị gỡ khỏi trang khi đóng nên Radix không trả tiêu điểm được: tự trả về nút đã mở hộp
  const [opener] = React.useState(() => (typeof document === 'undefined' ? null : document.activeElement));
  const fallback = React.useRef(returnFocus);
  React.useEffect(() => {
    fallback.current = returnFocus;
  });
  React.useEffect(
    () => () => {
      setTimeout(() => {
        const lost = !document.activeElement || document.activeElement === document.body;
        if (!lost) return;
        // Nút mở còn trên trang thì về đó; hộp tự mở (lúc mở tiêu điểm ở body) thì về chỗ dự phòng
        if (opener instanceof HTMLElement && opener.isConnected && opener !== document.body) opener.focus();
        else fallback.current?.()?.focus();
      }, 0);
    },
    [opener],
  );
  const block = (event: Event) => {
    if (!dismissable) event.preventDefault();
  };
  return (
    <Dialog.Root open onOpenChange={(open) => !open && dismissable && onClose()}>
      <Dialog.Content
        maxWidth="none"
        aria-describedby={undefined}
        onEscapeKeyDown={block}
        onPointerDownOutside={(event) => {
          if (!dismissable || !closeOnOutside) event.preventDefault();
        }}
        className={side === 'drawer' ? `app-drawer ${className}` : className}
      >
        {children}
      </Dialog.Content>
    </Dialog.Root>
  );
}

/** Tiêu đề hộp thoại. Không nhận id riêng: Radix tự nối id này với aria-labelledby của hộp thoại, đặt id khác thì hộp thoại mất tên. */
export function ModalTitle(props: { className?: string; children: React.ReactNode }) {
  return <Dialog.Title mb="0" {...props} />;
}
