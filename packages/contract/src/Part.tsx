import type {} from '@react-three/fiber'; // JSX typings for <group>
import React, { createContext, useContext, type ReactNode } from 'react';
import { makeHoverHandler, makePickHandler, makeUnhoverHandler, type StudioContextValue } from './pick';

const StudioContext = createContext<StudioContextValue>({ frame: 0 });

export function StudioProvider({ value, children }: { value: StudioContextValue; children?: ReactNode }) {
  return <StudioContext.Provider value={value}>{children}</StudioContext.Provider>;
}

export function useStudio(): StudioContextValue {
  return useContext(StudioContext);
}

export function Part({ id, children }: { id: string; children?: ReactNode }) {
  const ctx = useStudio();
  return (
    <group
      userData={{ part: id }}
      onClick={makePickHandler(id, ctx)}
      onPointerOver={makeHoverHandler(id, ctx)}
      onPointerOut={makeUnhoverHandler(ctx)}
    >
      {children}
    </group>
  );
}
