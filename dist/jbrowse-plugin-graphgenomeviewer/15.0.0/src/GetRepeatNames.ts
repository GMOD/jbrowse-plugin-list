import { RpcMethodType } from '@jbrowse/core/pluggableElementTypes'

import { adapterImplementing } from './adapterImplementing'

import type {
  CarrierStretch,
  NamedHaplotype,
  RepeatNameResult,
} from './repeatNames/sourceNames'
import type { RpcExecuteArgs } from '@jbrowse/core/rpc/RpcRegistry'

// The RepeatMasker families of carriers' own stretches, read by the graph
// track's own adapter from the files its config names. Asked with no
// stretches, it answers which haplotypes it names.

export interface GetRepeatNamesArgs {
  adapterConfig: Record<string, unknown>
  reads: CarrierStretch[]
}

export interface RepeatNames {
  haplotypes: Readonly<Record<string, NamedHaplotype>> | undefined
  names: RepeatNameResult[]
}

declare module '@jbrowse/core/rpc/RpcRegistry' {
  interface RpcRegistry {
    GetRepeatNames: {
      args: GetRepeatNamesArgs
      return: RepeatNames
    }
  }
}

interface RepeatNamesAdapter {
  getRepeatNames(
    reads: readonly CarrierStretch[],
    opts: { signal?: AbortSignal },
  ): Promise<RepeatNames>
}

export default class GetRepeatNames extends RpcMethodType<'GetRepeatNames'> {
  name = 'GetRepeatNames' as const

  async execute(args: RpcExecuteArgs<'GetRepeatNames'>) {
    const { reads, signal } = args
    const { adapter } = await adapterImplementing<RepeatNamesAdapter>(
      this.pluginManager,
      args,
      'getRepeatNames',
    )
    return adapter
      ? adapter.getRepeatNames(reads, { signal })
      : {
          haplotypes: undefined,
          names: reads.map((): RepeatNameResult => ({ kind: 'failed' })),
        }
  }
}
