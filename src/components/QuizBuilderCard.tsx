import React from 'react';
import { QuizBuilderStudio, QuizBuilderStudioProps } from './QuizBuilderStudio';

export type QuizBuilderCardProps = QuizBuilderStudioProps;

export const QuizBuilderCard: React.FC<QuizBuilderCardProps> = (props) => {
  return <QuizBuilderStudio {...props} />;
};
