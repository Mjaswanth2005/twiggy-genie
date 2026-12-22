import { Mastra } from '@mastra/core/mastra';
import { twiggyGenieAgent } from './agent';

export const mastra = new Mastra({
  agents: { twiggyGenieAgent },
});
