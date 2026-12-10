"use client";

import * as React from "react";
import * as SelectPrimitive from "@radix-ui/react-select";
import { Check, ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

const EMPTY_VALUE = "__classman_empty_select_value__";
type OptionElement = React.ReactElement<React.OptionHTMLAttributes<HTMLOptionElement>>;

type SelectProps = Omit<
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.Trigger>,
  "children" | "onChange" | "value" | "disabled"
> & {
  children?: React.ReactNode;
  value?: string;
  defaultValue?: string;
  name?: string;
  required?: boolean;
  disabled?: boolean;
  onChange?: React.ChangeEventHandler<HTMLSelectElement>;
  onValueChange?: (value: string) => void;
};

const Select = React.forwardRef<HTMLButtonElement, SelectProps>(
  ({
    children,
    className,
    value,
    defaultValue,
    onChange,
    onValueChange,
    id,
    name,
    required,
    disabled,
    ...triggerProps
  }, ref) => {
    const options = React.Children.toArray(children).filter(
      (child): child is OptionElement => React.isValidElement(child) && child.type === "option",
    );
    const hasEmptyOption = options.some((option) => option.props.value === "");
    const emptyLabel = options.find((option) => option.props.value === "")?.props.children;
    const firstValue = options.find((option) => option.props.value !== undefined)?.props.value ?? "";
    const [internalValue, setInternalValue] = React.useState(defaultValue ?? String(firstValue));
    const selectedValue = value ?? internalValue;
    const rootValue = selectedValue === "" && hasEmptyOption ? EMPTY_VALUE : selectedValue || undefined;

    const handleValueChange = (nextRootValue: string) => {
      const nextValue = nextRootValue === EMPTY_VALUE ? "" : nextRootValue;
      if (value === undefined) setInternalValue(nextValue);
      onValueChange?.(nextValue);
      if (onChange) {
        const target = { value: nextValue } as HTMLSelectElement;
        onChange({ target, currentTarget: target } as React.ChangeEvent<HTMLSelectElement>);
      }
    };

    return (
      <SelectPrimitive.Root value={rootValue} onValueChange={handleValueChange} disabled={disabled}>
        <SelectPrimitive.Trigger
          id={id}
          ref={ref}
          disabled={disabled}
          className={cn(
            "flex h-10 w-full items-center justify-between gap-2 rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground shadow-sm ring-offset-background placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50",
            className,
          )}
          {...triggerProps}
        >
          <SelectPrimitive.Value placeholder={emptyLabel} />
          <SelectPrimitive.Icon asChild><ChevronDown className="h-4 w-4 shrink-0 opacity-50" /></SelectPrimitive.Icon>
        </SelectPrimitive.Trigger>
        <SelectPrimitive.Portal>
          <SelectPrimitive.Content
            position="popper"
            sideOffset={4}
            className="relative z-[70] max-h-80 min-w-[var(--radix-select-trigger-width)] overflow-hidden rounded-md border border-border bg-popover text-popover-foreground shadow-md"
          >
            <SelectPrimitive.Viewport className="p-1">
              {options.map((option, index) => {
                const optionValue = String(option.props.value ?? option.props.children ?? "");
                const isEmpty = optionValue === "";
                const itemValue = isEmpty ? EMPTY_VALUE : optionValue;
                return (
                  <SelectPrimitive.Item
                    key={`${itemValue}-${index}`}
                    value={itemValue}
                    disabled={option.props.disabled}
                    className="relative flex w-full cursor-default select-none items-center rounded-sm py-1.5 pl-8 pr-2 text-sm outline-none focus:bg-accent focus:text-accent-foreground data-[disabled]:pointer-events-none data-[disabled]:opacity-50"
                  >
                    <span className="absolute left-2 flex h-3.5 w-3.5 items-center justify-center">
                      <SelectPrimitive.ItemIndicator><Check className="h-4 w-4" /></SelectPrimitive.ItemIndicator>
                    </span>
                    <SelectPrimitive.ItemText>{option.props.children}</SelectPrimitive.ItemText>
                  </SelectPrimitive.Item>
                );
              })}
            </SelectPrimitive.Viewport>
          </SelectPrimitive.Content>
        </SelectPrimitive.Portal>
        {name && (
          <select
            name={name}
            value={selectedValue}
            required={required}
            disabled={disabled}
            aria-hidden="true"
            tabIndex={-1}
            className="sr-only"
            onChange={() => undefined}
          >
            {options.map((option, index) => (
              <option key={`${String(option.props.value ?? index)}-${index}`} value={option.props.value ?? ""} disabled={option.props.disabled}>
                {option.props.children}
              </option>
            ))}
          </select>
        )}
      </SelectPrimitive.Root>
    );
  },
);
Select.displayName = "Select";

export { Select };
