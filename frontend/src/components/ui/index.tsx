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
} from '@radix-ui/themes';

type ButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  /** plain: giữ nguyên kiểu riêng (dòng danh sách, ô bảng, thẻ chọn). */
  variant?: 'primary' | 'dark' | 'success' | 'warn' | 'danger' | 'softDanger' | 'secondary' | 'link' | 'icon' | 'plain';
  size?: '1' | '2' | '3';
};

const LOOK = {
  primary: { variant: 'solid', color: 'blue', highContrast: false },
  dark: { variant: 'solid', color: 'gray', highContrast: true },
  success: { variant: 'solid', color: 'green', highContrast: false },
  warn: { variant: 'solid', color: 'amber', highContrast: false },
  danger: { variant: 'solid', color: 'red', highContrast: false },
  softDanger: { variant: 'soft', color: 'red', highContrast: false },
  secondary: { variant: 'surface', color: 'gray', highContrast: true },
  link: { variant: 'ghost', color: 'blue', highContrast: false },
} as const;

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'secondary', size = '2', color: _color, ...props },
  ref,
) {
  if (variant === 'plain') {
    return (
      <Reset>
        <button ref={ref} {...props} />
      </Reset>
    );
  }
  if (variant === 'icon') {
    return <IconButton ref={ref} size={size} variant="ghost" color="gray" {...props} />;
  }
  return <RadixButton ref={ref} size={size} {...LOOK[variant]} {...props} />;
});

type InputProps = Omit<React.InputHTMLAttributes<HTMLInputElement>, 'size' | 'color'>;

export const Input = React.forwardRef<HTMLInputElement, InputProps>(function Input({ type = 'text', ...props }, ref) {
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
  children: React.ReactNode;
}

/** Hộp thoại: giữ tiêu điểm bên trong, đóng bằng Esc hoặc bấm ra ngoài. Tiêu đề phải bọc trong ModalTitle. */
export function Modal({ onClose, dismissable = true, closeOnOutside = true, className = '', side = 'center', children }: ModalProps) {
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

export function ModalTitle(props: { id?: string; className?: string; children: React.ReactNode }) {
  return <Dialog.Title mb="0" {...props} />;
}
