import type { ReactElement } from 'react';
import {
  bundleIcon,
  BeakerFilled,
  BeakerRegular,
  BookOpenFilled,
  BookOpenRegular,
  DataBarVerticalFilled,
  DataBarVerticalRegular,
  FlowFilled,
  FlowRegular,
  LibraryFilled,
  LibraryRegular,
  MergeFilled,
  MergeRegular,
  OptionsFilled,
  OptionsRegular,
  RocketFilled,
  RocketRegular,
  ShieldCheckmarkFilled,
  ShieldCheckmarkRegular,
} from '@fluentui/react-icons';
import type { TabId } from '../nav';

const Guide = bundleIcon(BookOpenFilled, BookOpenRegular);
const Scenarios = bundleIcon(LibraryFilled, LibraryRegular);
const Playground = bundleIcon(BeakerFilled, BeakerRegular);
const Evaluate = bundleIcon(DataBarVerticalFilled, DataBarVerticalRegular);
const Policy = bundleIcon(OptionsFilled, OptionsRegular);
const Robustness = bundleIcon(ShieldCheckmarkFilled, ShieldCheckmarkRegular);
const Pipeline = bundleIcon(FlowFilled, FlowRegular);
const Hybrid = bundleIcon(MergeFilled, MergeRegular);
const Deploy = bundleIcon(RocketFilled, RocketRegular);

export const NAV_ICONS: Record<TabId, ReactElement> = {
  guide: <Guide />,
  scenarios: <Scenarios />,
  playground: <Playground />,
  evaluate: <Evaluate />,
  policy: <Policy />,
  robustness: <Robustness />,
  pipeline: <Pipeline />,
  hybrid: <Hybrid />,
  deploy: <Deploy />,
};
