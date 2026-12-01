'use client';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { CreateFormActions } from '@/components/vacancies/create-form-actions';

/** The create form's real footer; it reads the draft count through a query, so the gallery gives it a private client. */
export function CreateFooterDemo() {
  const [queryClient] = useState(() => new QueryClient());
  return (
    <QueryClientProvider client={queryClient}>
      <CreateFormActions
        listHref="/dev/ui"
        pendingMode={null}
        feedback={null}
        draftCount={0}
        onSubmit={() => undefined}
      />
    </QueryClientProvider>
  );
}
