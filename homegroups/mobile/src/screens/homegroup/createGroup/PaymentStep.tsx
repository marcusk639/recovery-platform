import React from 'react';
import {Text, View} from 'react-native';
import {CardForm, type CardFormView} from '@stripe/stripe-react-native';
import PaymentDescription from './PaymentDescription';
import {styles} from './styles';

type Props = {onCardChange: (card: CardFormView.Details) => void};

/** Step 4: the subscription terms and the card form. */
const PaymentStep: React.FC<Props> = ({onCardChange}) => (
  <View style={styles.stepContainer}>
    <Text style={styles.stepTitle}>Payment Information</Text>
    <PaymentDescription />
    <CardForm
      onFormComplete={onCardChange}
      style={styles.cardForm}
      cardStyle={styles.cardFormStyle}
      testID="create-group-card-form"
    />
  </View>
);

export default PaymentStep;
