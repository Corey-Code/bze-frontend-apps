'use client';

import { createContext } from 'react';
import { AppSettings, BeeZeeEndpoints } from '../types/settings';

export interface SettingsContextType {
    settings: AppSettings;
    isLoaded: boolean;
    /** The viewer's saved fee denom (BZE when none saved). Never changed by a page override. */
    feeDenom: string;
    /** A temporary, page-level fee denom that wins over the saved one while set (never saved). */
    feeDenomOverride?: string;
    setFeeDenomOverride: (denom?: string) => void;
    saveSettings: (newSettings: AppSettings) => boolean;
    updateEndpoints: (endpoints: BeeZeeEndpoints) => boolean;
    updatePreferredFeeDenom: (preferredFeeDenom?: string) => boolean;
    resetToDefaults: () => boolean;
    getEndpoints: () => BeeZeeEndpoints;
    defaultSettings: AppSettings;
}

export const SettingsContext = createContext<SettingsContextType | undefined>(undefined);
