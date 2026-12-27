import type { ReactNode } from 'react'

import {
  AddModelCredentialModal,
  type AddModelCredentialModalProps,
} from './add-model-credential-modal.js'

export function ModelsProviderFormModal(props: AddModelCredentialModalProps): ReactNode {
  return <AddModelCredentialModal {...props} />
}
