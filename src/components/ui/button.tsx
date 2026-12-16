import type { VariantProps } from 'class-variance-authority'
import { buttonVariants } from './button-variants'
import type { ButtonHTMLAttributes } from 'react'
import { cn } from '../../lib/utils'

export interface ButtonProps
  extends
    ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {}

export function Button({ className, variant, size, ...props }: ButtonProps) {
  return (
    <button
      className={cn(buttonVariants({ variant, size }), className)}
      {...props}
    />
  )
}
