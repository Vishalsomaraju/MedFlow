import { Router, type NextFunction, type Request, type Response } from 'express';
import type { ExplanationRequest, SupplyExplanation } from '@shared/contracts/explanation';
import { validateExplanationRequest } from '../validators/explanationValidator';

export function createExplanationsRouter(
  generateExplanation: (req: ExplanationRequest) => Promise<SupplyExplanation>,
): Router {
  const router = Router();

  router.post('/explanations', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const validated = validateExplanationRequest(req.body);
      if (!validated.ok) {
        res.status(400).json({
          error: 'Invalid scenario explanation payload.',
          issues: validated.issues.slice(0, 10),
        });
        return;
      }
      const explanation = await generateExplanation(validated.value);
      res.status(200).json(explanation);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
